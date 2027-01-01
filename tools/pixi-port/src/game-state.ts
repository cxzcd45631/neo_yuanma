import type { DataHandler } from './data-handler';
import {
    buildGameData,
    generateTreasure,
    initialConditionIds,
    type EncounterRow,
    type GameData,
    type ItemDef,
    type OwnedItem,
    type ResponseRule,
} from './game-data';
import type { SkillSelection } from './new-game';
import { WorldSession, type MoveResult } from './world-session';
import { computePlayerStats, hexDistance, type PlayerGameOverState, type PlayerGameStats, type SaveDeleteResult, type WorldHost, type WorldMessage } from './world-core';
import { GUIFIT_CAN_SOCKET, GUIFIT_CAN_SOCKET_SWAP, INV_SLOT_ORDER, InventorySystem, type ItemInstance, type InventoryHost, type MoveToContainerOptions, type MoveToSlotOptions } from './inventory';
import { WOUND_SLOT_IDS, WoundSystem } from './wounds';
import { generateTreasureLoot, applyToolWearAndDischarge, chargeSupplyForInstance, dischargeInstance, isChargedProfiles, spawnFullItem } from './loot';
import { CampService, type CampHost, type CampHexRef } from './camps';
import { applyPlayerStartingEquipment, auditPlayerStartingEquipment, PLAYER_STARTING_EQUIPMENT, type StartingEquipmentResult } from './starting-equipment';
import type { HexTile } from './world-core';
import { CraftSession, type CraftHost } from './crafting';
import { buildResponseOptions, resolveNormalResponseRule, type ScavItemRef } from './scavenge';
import { isAIExclusiveEncounter } from './ai-encounters';
import { CreatureConditionEngine, FIELDS_ABSENT_ON_CREATURE, ItemUseSystem, isCreatureConditionFullySupported, type UseOutcome, type DressOutcome } from './medical';

export const SAVE_GAME_KEY = 'nsSGv1';

// World-map story encounters with verified XML rows and supported response
// targets. Trigger 12 -> encounter 67 ("第一片废墟") is the first supported one.
export const SUPPORTED_WORLD_ENCOUNTER_IDS = new Set<number>([67, 23, 134, 1399, 2215, 70, 2250, 65, 2262, 2263, 840, 841, 869, 2251, 2252]);

export type PoolEntry = {
    key: string;
    id: string;
    def: ItemDef;
    source: 'treasure' | 'inventory' | 'ground' | 'skill';
    uid?: number;
};

export type ResponseOption = {
    key: string;
    id: string;
    def: ItemDef;
    desc: string;
    uid?: number;
};

export type EventVisit = {
    eventId: number;
    name: string;
    type: number;
    conditionsAdded: number[];
    conditionsRemoved: number[];
    teleport: { x: number; y: number } | null;
    price: number;
    removedItems: OwnedItem[];
    failedRemovals: { id: string; count: number; reason: string; message: string }[];
    rewards: OwnedItem[];
};

export type EncounterTransition = {
    fromEvent: number;
    fromName: string;
    responseItems: { id: string; desc: string }[];
    ruleRaw: string;
    targetId: number;
    targetName: string;
    leftFacility: boolean;
};

export type StateItem = OwnedItem & { name: string; desc: string };

// Encounter engine for the opening facility chain. Implements the generic
// Encounter/PlayerResponse/ApplyEncounter rules from the AS3 source against the
// XML tables; unimplemented branches are recorded in `unsupported`.
export class EncounterEngine {
    readonly data: GameData;
    readonly skills: string[];
    readonly traits: string[];
    readonly conditions = new Map<number, number>(); // aCurrentStates (!bPermanent only): m_nStacked counts
    readonly conditionStartMs = new Map<number, number>(); // active condition m_objDate
    readonly immunities = new Set<number>(); // Creature.m_vImmunities
    readonly crippled = new Set<number>(); // Creature.m_dictCrippled (1..4 active)
    readonly inv: InventorySystem;
    readonly wounds: WoundSystem;
    readonly condEngine: CreatureConditionEngine;
    readonly itemUse: ItemUseSystem;
    readonly campService: CampService;
    readonly vitals = { blood: 1, immune: 1, pain: 1, coreTemp: 98.6, foodDebt: 0, waterDebt: 0, sleepDebt: 0 };
    readonly vitalsBase = { blood: 1, immune: 1, pain: 1 }; // m_fBloodLeftBase / m_fImmuneLeftBase / m_fPainLeftBase
    alive = true;
    knownRecipeIds: number[] = [];
    craftSession: CraftSession | null = null;
    deathReason = '';
    startDate = { year: 2064, month: 9, day: 14, hour: 6 };
    gameStats: PlayerGameStats | null = null;
    gameOver: PlayerGameOverState | null = null;
    readonly revealedHexes = new Set<string>();
    readonly mapLabels = new Map<string, string>();
    readonly teleportTrail: { x: number; y: number }[] = [];
    readonly consumedTriggers = new Set<number>();
    readonly messages: WorldMessage[] = [];
    readonly unsupportedWorld: string[] = [];
    playerName = '你';
    startHex = { x: 20, y: 164 };
    world: WorldSession | null = null;
    money = 0;
    morale = 0; // Creature.m_fMorale numeric var
    hex = { x: 0, y: 0 };
    date = { year: 2064, month: 9, day: 14, hour: 6 };
    currentEvent = 0;
    readonly visited: number[] = [];
    readonly visits: EventVisit[] = [];
    readonly transitions: EncounterTransition[] = [];
    readonly unsupported: string[] = [];
    leftFacility = false;
    responsePool: PoolEntry[] = [];
    availableOptions: ResponseOption[] = [];
    startingEquipment: StartingEquipmentResult | null = null;
    private uid = 1;

    constructor(
        private readonly dh: DataHandler,
        selection: SkillSelection,
    ) {
        this.data = buildGameData(dh);
        this.playerName = this.data.playerBase.name || '你';
        this.skills = [...selection.skills];
        this.traits = [...selection.traits];
        const invHost: InventoryHost = {
            addCondition: (id) => this.addCondition(id),
            removeCondition: (id) => this.removeCondition(id),
            message: (text, color) => this.message(text, color),
            noteUnsupported: (text) => (this.world ? this.noteWorldUnsupported(text) : this.noteUnsupported(text)),
            onInventoryChanged: () => this.onInventoryChanged(),
            onWoundSlotEquipChange: (slotIndex, item, add) => this.applyWoundItemEquipConditions(slotIndex, item, add),
            gameNowMs: () => this.gameNowMs(),
            conditionDef: (id) => this.data.conditions.get(id),
            isCharged: (uid, uses, hours, hexes) => {
                const it = this.inv.items.get(uid);
                if (!it) return false;
                return isChargedProfiles(this.data, it.def.chargeProfileIds, chargeSupplyForInstance(this.inv, uid), uses, hours, hexes);
            },
            currentHexMapIndex: () => (this.world ? this.world.currentHex.index : null),
            currentHexKey: () => (this.world?.currentHex ? `${this.world.currentHex.col},${this.world.currentHex.row}` : null),
            setCampConditionFlag: (active) => {
                // ItemCamp.Condition is a custom PlayerCondition with m_nID=394 (fDuration=0, 5 custom modifiers).
                if (active) this.conditions.set(394, 1);
                else if (this.conditions.has(394)) {
                    this.conditions.delete(394);
                    this.conditionStartMs.delete(394);
                }
            },
        };
        this.inv = new InventorySystem((id) => this.data.items.get(id), invHost);
        this.condEngine = new CreatureConditionEngine(
            { conditions: this.conditions, startMs: this.conditionStartMs, immunities: this.immunities },
            {
                data: this.data,
                getNowMs: () => this.gameNowMs(),
                applyFields: (id, sign, rng) => this.wounds.applyConditionFieldEffects(id, sign, rng),
                onUnsupportedEffect: (cid, detail) => this.noteConditionSideEffectOnce(cid, detail),
                applyArmorWound: (params, positive) => this.wounds.armorWound(params, positive),
                onChangeFactionRep: (params, positive) => this.applyConditionFactionRep(params, positive),
                onConditionFatal: (cid) => this.onFatalCondition(cid),
                announceCondition: (cid) => {
                    const d = this.data.conditions.get(cid);
                    if (!d) return;
                    const colors = [0xffffff, 0xff5d37, 0x00ff00, 0xffc600];
                    this.message(d.desc.replace(/<us>/gi, this.playerName), colors[d.colorIndex] ?? 0xffffff);
                },
            },
        );
        this.wounds = new WoundSystem({
            addCondition: (id, opts) => this.addCondition(id, opts),
            removeCondition: (id, opts) => this.removeCondition(id, opts),
            hasCondition: (id) => (this.conditions.get(id) ?? 0) > 0,
            getConditionDesc: (id) => this.data.conditions.get(id)?.desc ?? '',
            getConditionColorIndex: (id) => this.data.conditions.get(id)?.colorIndex ?? 0,
            getConditionFields: (id) => {
                const d = this.data.conditions.get(id);
                return d ? { fieldNames: d.fieldNames, modifiers: d.modifiers } : undefined;
            },
            isConditionFatal: (id) => this.data.conditions.get(id)?.fatal ?? false,
            getHealPerHour: () => {
                const st = computePlayerStats(this.data, this.conditions, this.activeCampExtraMods()).stats;
                return st.m_fHealPerHour + st.m_fHealPerHourMod;
            },
            onWoundConditionCross: () => {
                // GUIInventoryWound EndTurn threshold cross: m_sprOwner.Resting = false (line 504).
                if (this.world?.resting) this.world.setResting(false);
            },
            onPlayerWounded: (rng) => {
                // Creature.CauseWound: sleeping creature is ForceAwake() after Damage (lines 897-900).
                if (this.world?.asleep) this.world.forceAwake(rng);
            },
            getBlood: () => this.vitals.blood,
            setBlood: (v) => { this.vitals.blood = v; },
            getImmune: () => this.vitals.immune,
            setImmune: (v) => { this.vitals.immune = v; },
            getPainLevel: () => this.vitals.pain,
            setPainLevel: (v) => { this.vitals.pain = v; },
            message: (text, color) => this.message(text, color),
            noteUnsupported: (text) => (this.world ? this.noteWorldUnsupported(text) : this.noteUnsupported(text)),
            onWoundsChanged: () => this.onWoundsChanged(),
            ownerName: () => this.playerName,
            getConditionDef: (id) => this.data.conditions.get(id),
            gameNowMs: () => this.gameNowMs(),
            applyCreatureField: (field, delta, rng) => this.applyCreatureField(field, delta, rng),
            hasWoundSocketedItem: (woundId) => this.inv.slotItems(woundId).length > 0,
            removeWoundDressing: (woundId, reason) => this.itemUse.removeWoundDressingRetained(woundId, reason),
            socketGeneratedOnWound: (woundId, defId) => this.itemUse.socketGeneratedOnWound(woundId, defId),
            onOwnerUpdateStatus: () => { if (this.world) this.world.updateStatus(); },
            equipDegradeInSlot: (slotIndex, amount, rng) => this.equipDegradeInSlotForArmor(slotIndex, amount, rng),
        });
        this.campService = new CampService(this.data, this.inv, this.createCampHost());
        this.itemUse = new ItemUseSystem(this.data, this.inv, this.wounds, {
            aliveFlag: () => this.alive,
            captureMedicalState: () => this.captureMedicalState(),
            restoreMedicalState: (snap) => this.restoreMedicalState(snap),
            afterMedicalChange: () => this.afterMedicalChange(),
            noteMedicalUnsupported: (text) => (this.world ? this.noteWorldUnsupported(text) : this.noteUnsupported(text)),
            onWoundDressingRetainedMessage: (text) => this.message(text, 0xffc600),
            worldHexKey: () => (this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey()),
            activeConditionCount: (id) => this.conditions.get(id) ?? 0,
        });
        this.initState();
        const opening = this.findOpeningEncounter();
        if (opening != null) this.enterEncounter(opening, { initial: true });
        else {
            this.noteUnsupported('开始位置没有匹配的 encountertrigger，无法进入开场遭遇');
            this.leftFacility = true;
            this.currentEvent = 1;
        }
    }

    private initState(): void {
        const gv = this.data.gameVars;
        const num = (name: string, fallback: number) => {
            const value = Number(gv.get(name));
            return Number.isFinite(value) ? value : fallback;
        };
        this.hex = { x: num('nStartHexX', 20), y: num('nStartHexY', 164) };
        this.startHex = { ...this.hex };
        this.date = {
            year: num('nStartDateYear', 2064),
            month: num('nStartDateMonth', 9),
            day: num('nStartDateDay', 14),
            hour: num('nStartDateHour', 6),
        };
        this.startDate = { ...this.date };
        // Creature 23 base conditions + selected skill/flaw aPossessConditions.
        const { added, removed } = initialConditionIds(this.data, this.skills, this.traits);
        for (const id of added) this.addCondition(id);
        for (const id of removed) this.removeCondition(id);
        // DM.StartGame: AddItemToSlot for 78.4 (slot 11), 88.0 (slot 23),
        // 89.0 (slot 5). Each DataHandler.GetItem creates an independent
        // ItemInstance (component/contents treasure rolls included) and
        // socketing applies aEquipConditions through InventorySystem.
        const startResult = applyPlayerStartingEquipment(this.data, this.inv, {
            roll: () => Math.random(),
            captureConditions: () => ({
                conditions: new Map(this.conditions),
                conditionStartMs: new Map(this.conditionStartMs),
            }),
            restoreConditions: (snapshot) => {
                const snap = snapshot as { conditions: Map<number, number>; conditionStartMs: Map<number, number> };
                this.conditions.clear();
                for (const [id, count] of snap.conditions) this.conditions.set(id, count);
                this.conditionStartMs.clear();
                for (const [id, ms] of snap.conditionStartMs) this.conditionStartMs.set(id, ms);
            },
        });
        this.startingEquipment = startResult;
        if (!startResult.ok) {
            this.noteUnsupported(`开局装备生成失败，已完整回滚: ${startResult.reason}`);
        }
        this.checkCarriedRecipeHints();
    }

    // EncounterCheck trigger evaluation at StartGame's start hex/date. The
    // opening encounter is resolved before the procedural map is materialized;
    // bHexBased trigger candidates are recorded as unsupported (design stage 3).
    // locBased uses MapUtils.GetHexDistance and dateBased compares JS Date fields.
    private findOpeningEncounter(): number | null {
        const triggered: { encounterId: number; triggerId: number; unique: boolean }[] = [];
        const hexBasedUnknown: number[] = [];
        for (const trigger of this.data.triggers) {
            if (trigger.locBased) {
                const distance = hexDistance({ x: Math.floor(this.hex.x), y: Math.floor(this.hex.y) }, trigger.area);
                if (distance > trigger.area.radius) continue;
            }
            if (trigger.dateBased && !this.dateWithin(trigger.dateMin, trigger.dateMax)) continue;
            if (trigger.hexBased) {
                const target = this.data.encounters.get(trigger.encounterId);
                if (target && this.conditionsSatisfied(target)) hexBasedUnknown.push(trigger.id);
                continue;
            }
            if (!(Math.random() < trigger.chance)) continue;
            const target = this.data.encounters.get(trigger.encounterId);
            if (!target || !this.conditionsSatisfied(target)) continue;
            if (trigger.encounterId !== 1) triggered.push({ encounterId: trigger.encounterId, triggerId: trigger.id, unique: trigger.unique });
        }
        if (hexBasedUnknown.length) {
            this.noteUnsupported(
                `遭遇触发器 ${hexBasedUnknown.join(', ')} 依赖地块类型(bHexBased)，地图地形未移植，无法判定是否触发`,
            );
        }
        if (triggered.length === 0) return null;
        for (const entry of triggered) if (entry.unique) this.consumedTriggers.add(entry.triggerId);
        if (triggered.length > 1) {
            const ids = triggered.map((t) => t.encounterId);
            this.noteUnsupported(`开始位置同时触发多个遭遇 ${ids.join(', ')}；按 DM.NextEncounter 从队列尾弹出`);
        }
        return triggered[triggered.length - 1].encounterId;
    }

    private dateWithin(min: string, max: string): boolean {
        const parse = (value: string) => value.split('-').map(Number);
        const [minY, minM, minD, minH] = parse(min);
        const [maxY, maxM, maxD, maxH] = parse(max);
        // EncounterTrigger.Triggered compares date fields; XML months are the
        // 0-based arguments passed to new Date(year, month, day, hour).
        const c = this.date;
        const jsMonth = c.month - 1;
        const hour = Math.floor(c.hour);
        return (
            hour >= minH && hour <= maxH &&
            c.day >= minD && c.day <= maxD &&
            jsMonth >= minM && jsMonth <= maxM &&
            c.year >= minY && c.year <= maxY
        );
    }

    addCondition(id: number, opts?: { announce?: boolean; rng?: () => number }): void {
        if (id <= 0) return;
        this.condEngine.add(id, opts);
        this.afterConditionBatch();
    }

    removeCondition(id: number, opts?: { rng?: () => number }): void {
        if (id <= 0) return;
        this.condEngine.remove(id, opts);
        this.afterConditionBatch();
    }

    private afterConditionBatch(): void {
        if (this.condEngine.batchDepth > 0) return;
        if (this.world) {
            this.world.onExternalConditionsChanged();
            this.world.updateStatus();
        }
    }

    private afterMedicalChange(): void {
        if (this.world) {
            this.world.onExternalConditionsChanged();
            this.world.updateStatus();
        }
    }

    gameNowMs(): number {
        const d = this.date;
        const wholeHour = Math.floor(d.hour);
        return Date.UTC(d.year, d.month - 1, d.day, wholeHour) + (d.hour - wholeHour) * 3600000;
    }

    // Immediate non-stat Creature fields (stat modifiers are handled by computePlayerStats).
    applyCreatureField(field: string, delta: number, rng: () => number = Math.random): boolean {
        if (!field) return true;
        if (field === 'fFoodDebt') { this.vitals.foodDebt += delta; return true; }
        if (field === 'fWaterDebt') { this.vitals.waterDebt += delta; return true; }
        if (field === 'fSleepDebt') { this.vitals.sleepDebt += delta; return true; }
        if (field === 'fCoreTemp') { this.vitals.coreTemp += delta; return true; }
        if (field === 'm_fBloodLeftBase') { this.vitalsBase.blood += delta; return true; }
        if (field === 'm_fImmuneLeftBase') { this.vitalsBase.immune += delta; return true; }
        if (field === 'm_fPainLeftBase') { this.vitalsBase.pain += delta; return true; }
        if (field === 'm_fMovesLeft') {
            if (this.world) { this.world.movesLeft += delta; return true; }
            this.noteUnsupported('条件字段 m_fMovesLeft 在世界地图外未持久存储（仅记录）');
            return false;
        }
        if (field === 'Money') { this.money += delta; return true; }
        if (field === 'm_fMorale') { this.morale += delta; return true; }
        if (field === 'Threat') { this.morale += delta * (this.world?.currentAttackMode?.morale ?? 0); return true; }
        if (field === 'AddRecipe') { const rid = Math.trunc(delta); if (rid > 0) this.learnRecipe(rid); return true; }
        if (field === 'KnockDown') {
            this.addCondition(143, { rng });
            this.addCondition(147, { rng });
            return true;
        }
        if (FIELDS_ABSENT_ON_CREATURE.has(field)) return true; // Creature.hasOwnProperty(field) === false in AS3
        if (field === 'Crippled') {
            const code = Math.trunc(delta);
            if (code !== 0) this.applyCrippledChange(code, rng);
            return true;
        }
        this.noteUnsupported(`条件字段 ${field} 的直接副作用未完整建模`);
        return false;
    }

    // Creature.ChangeFactionRep effect (src/Creature.as:2102-2138). Applied on
    // the player it updates the player's standing toward the target faction and
    // any same-faction (faction 0) occupant on the current hex.
    private applyConditionFactionRep(params: string[], positive: boolean): void {
        if (!this.world) {
            this.noteUnsupported('条件效果 ChangeFactionRep 在世界地图外未接入');
            return;
        }
        this.world.applyConditionFactionRep(params, positive);
    }

    // Creature.set Crippled (src/Creature.as:2299-2352): record m_dictCrippled,
    // drop held hand item (slots 20/21) and socket 20.1 when crippled, then
    // chain conditions 188 (both arms), 192 (both legs) and 477 (any leg).
    private applyCrippledChange(code: number, rng: () => number): void {
        const which = Math.abs(code);
        const active = code > 0;
        if (which < 1 || which > 4) {
            this.noteUnsupported(`条件字段 Crippled 值 ${code} 超出 1..4`);
            return;
        }
        if (active) this.crippled.add(which);
        else this.crippled.delete(which);
        if (which === 1 || which === 2) {
            const slot = which === 1 ? 20 : 21;
            const uids = this.inv.slotItems(slot);
            const top = uids.length > 0 ? uids[uids.length - 1] : null;
            const topInst = top != null ? this.inv.items.get(top) : null;
            // Slot.RemoveItem refuses socket-locked items (20.1), so DropItem
            // returns null and the locked marker stays socketed.
            if (top != null && topInst && !topInst.def.socketLocked) this.dropCrippledHeldItem(top, slot);
            if (active) {
                const created = this.inv.createInstance('20.1', 1);
                if (created.length > 0) {
                    const moved = this.inv.moveToSlot(created[0].uid, slot);
                    if (!moved.ok) {
                        this.noteUnsupported(`Crippled 替换物 20.1 无法放入槽位 ${slot}: ${moved.message}`);
                    }
                } else {
                    this.noteUnsupported('Crippled 替换物 20.1 无法创建');
                }
            }
        }
        const has = (id: number) => (this.conditions.get(id) ?? 0) > 0;
        const bothArms = this.crippled.has(1) && this.crippled.has(2);
        if (bothArms && !has(188)) this.addCondition(188, { rng });
        else if (!bothArms && has(188)) this.removeCondition(188, { rng });
        const bothLegs = this.crippled.has(3) && this.crippled.has(4);
        if (bothLegs && !has(192)) this.addCondition(192, { rng });
        else if (!bothLegs && has(192)) this.removeCondition(192, { rng });
        const anyLeg = this.crippled.has(3) || this.crippled.has(4);
        if (anyLeg && !has(477)) this.addCondition(477, { rng });
        else if (!anyLeg && has(477)) this.removeCondition(477, { rng });
    }

    private dropCrippledHeldItem(uid: number, slot: number): void {
        const hexKey = this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey();
        const ground = this.inv.groundContainer(hexKey, true);
        if (ground && this.inv.moveToContainer(uid, ground.uid, { auto: true }).ok) return;
        if (this.world) {
            const camps = [...(this.inv.tileCamps.get(this.world.currentHex.index) ?? [])];
            for (const campUid of camps) {
                if (!this.inv.items.has(campUid)) continue;
                if (this.inv.moveToContainer(uid, campUid, { auto: true }).ok) return;
            }
        }
        const name = this.inv.items.get(uid)?.def.name ?? `uid=${uid}`;
        const msg = `Crippled 掉落槽位 ${slot} 物品 ${name} 失败：地面与营地无空间`;
        if (this.world) this.noteWorldUnsupported(msg);
        else this.noteUnsupported(msg);
    }

    private noteConditionSideEffectOnce(cid: number, detail: string): void {
        const text = `条件 ${cid} 的效果/字段未实现已跳过: ${detail}`;
        if (this.world) this.noteWorldUnsupported(text);
        else this.noteUnsupported(text);
    }

    onFatalCondition(id: number): void {
        const def = this.data.conditions.get(id);
        const name = def?.name || `#${id}`;
        const desc = (def?.desc ?? '').replace(/<us>/gi, this.playerName);
        this.markPlayerDead(`致命条件 ${id}（${desc || name}）`);
    }

    markPlayerDead(reason: string): void {
        if (!this.alive) return;
        this.alive = false;
        this.deathReason = reason;
        this.message(`${this.playerName} 死亡（${reason}）。`, 0xff5d37);
        const msg = `玩家死亡已发生(${reason})：EndGame/GameOver 需由正式 EndTurn 或战斗死亡结算触发；结算前已安全阻断世界移动/回合/搜寻/医疗`;
        this.noteUnsupported(msg);
        if (this.world) this.noteWorldUnsupported(msg);
    }

    // DataHandler.DeleteSave (m_strSaveGameBind = "nsSGv1"): erase only when
    // the bound save data contains objSG; storage errors propagate so the death
    // transaction can roll back instead of silently losing the save.
    readSaveGameRaw(): string | null {
        try {
            return localStorage.getItem(SAVE_GAME_KEY);
        } catch (error) {
            throw Error('读取存档失败: ' + (error instanceof Error ? error.message : String(error)));
        }
    }

    writeSaveGameRaw(raw: string): void {
        try {
            localStorage.setItem(SAVE_GAME_KEY, raw);
        } catch (error) {
            throw Error('写入存档失败: ' + (error instanceof Error ? error.message : String(error)));
        }
    }

    restoreSaveGameRaw(raw: string | null): void {
        try {
            if (raw == null) localStorage.removeItem(SAVE_GAME_KEY);
            else localStorage.setItem(SAVE_GAME_KEY, raw);
        } catch {
            // Rollback is best-effort only if storage itself is unavailable.
        }
    }

    deleteSaveGame(): SaveDeleteResult {
        const raw = this.readSaveGameRaw();
        if (raw == null) return { key: SAVE_GAME_KEY, existed: false, deleted: false };
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return { key: SAVE_GAME_KEY, existed: true, deleted: false };
        }
        const objSG = parsed && typeof parsed === 'object'
            ? (parsed as { objSG?: unknown }).objSG
            : undefined;
        if (objSG == null) return { key: SAVE_GAME_KEY, existed: true, deleted: false };
        try {
            localStorage.removeItem(SAVE_GAME_KEY);
        } catch (error) {
            throw Error('删除存档失败: ' + (error instanceof Error ? error.message : String(error)));
        }
        return { key: SAVE_GAME_KEY, existed: true, deleted: true };
    }

    private applyWoundItemEquipConditions(slotIndex: number, item: ItemInstance, add: boolean): void {
        const w = this.wounds.getWound(slotIndex);
        if (!w) return;
        for (const entry of item.def.equipConditions) {
            if (entry.slot !== slotIndex) continue;
            let c = entry.condition;
            if (!add) c = -c;
            if (c > 0) this.wounds.addWoundCondition(w, c);
            else if (c < 0) this.wounds.removeWoundCondition(w, -c);
        }
        if (this.world) this.world.updateStatus();
    }

    // PlayerCondition.Update loop for WorldSession.playerEndTurn (hours > 0).
    onCreatureEndTurnConditions(_hours: number, rng: () => number): void {
        this.condEngine.updateAll(this.gameNowMs(), rng);
        this.afterConditionBatch();
    }

    degradeWoundEquipmentForTurn(hours: number, rng: () => number): void {
        const n = this.itemUse.degradeWoundEquipment(hours, rng);
        if (n > 0) this.afterConditionBatch();
        this.inv.snapshot();
        if (this.world) this.world.updateStatus();
    }

    private equipDegradeInSlotForArmor(slotIndex: number, amount: number, rng: () => number = Math.random): void {
        // GUIInventoryWound.Damage calls _loc13_.EquipDegrade(amount) on the overlap slot item.
        for (const uid of this.inv.slotItems(slotIndex)) {
            const inst = this.inv.items.get(uid);
            if (!inst || inst.slotIndex == null) continue;
            let nd = inst.durability - inst.def.degradePerEquipHour * amount;
            if (!Number.isFinite(nd)) nd = 1;
            if (nd < 0) nd = 0;
            inst.durability = nd;
            if (inst.durability <= 0) this.itemUse.replaceDegradedGuaranteed(inst.uid, 0, rng);
        }
    }

    applyPointerConditionFields(id: number, sign: number, rng?: () => number): void {
        this.wounds.applyConditionFieldEffects(id, sign, rng);
    }

    // ---- Stage 9 camp / rest / time-degradation WorldHost hooks ----
    private campHexRef(t?: HexTile): CampHexRef {
        const tile = t ?? this.world?.currentHex;
        if (tile) return { index: tile.index, col: tile.col, row: tile.row, defaultCampId: tile.type.defaultCampId, campItemsMax: tile.type.campItems };
        return { index: 0, col: this.hex.x, row: this.hex.y, defaultCampId: 517, campItemsMax: 5 };
    }

    private createCampHost(): CampHost {
        return {
            currentHex: () => this.campHexRef(),
            addCondition: (id, rng) => this.addCondition(id, { rng }),
            removeCondition: (id, rng) => this.removeCondition(id, { rng }),
            hasCondition: (id) => (this.conditions.get(id) ?? 0) > 0,
            message: (text, color) => this.message(text, color),
            noteUnsupported: (text) => (this.world ? this.noteWorldUnsupported(text) : this.noteUnsupported(text)),
            onCampChanged: () => { if (this.world) this.world.mapVersion += 1; },
        };
    }

    activeCampExtraMods(): { field: string; value: number }[] {
        // ItemCamp.Condition custom PlayerCondition fields applied to player Creature.
        const camp = this.inv.topItemInSlot(208);
        if (!camp?.camp) return [];
        const fields = ['m_fSleepAwareness', 'm_fVisibility', 'WetTempAdjustMod', 'm_fHealPerHourMod', 'fSleepQuality'];
        return fields.map((field, i) => ({ field, value: camp.camp!.conditionModifiers[i] ?? 0 }));
    }

    worldAddCondition(id: number, rng?: () => number): void {
        this.addCondition(id, { rng });
    }

    worldRemoveCondition(id: number, rng?: () => number): void {
        this.removeCondition(id, { rng });
    }

    updateCampItems(rng?: () => number): void {
        if (this.world) this.campService.updateCampItems(this.campHexRef(), rng ?? Math.random);
    }

    onHexMovedCraftClear(): void {
        if (this.craftSession) this.craftSession.closePanel();
        if (this.world) this.world.mapVersion += 1;
    }

    private equipDegradeTree(uid: number, hours: number): void {
        const item = this.inv.items.get(uid);
        if (!item) return;
        for (const cu of [...item.components]) this.equipDegradeTree(cu, hours);
        let nd = item.durability - item.def.degradePerEquipHour * hours;
        if (!Number.isFinite(nd)) nd = 1;
        if (nd <= 0) nd = 0;
        item.durability = nd;
    }

    // ItemInstance.TimeDegrade (src/ItemInstance.as:984-1036) using m_objLastDegradeDate deltas.
    private timeDegradeTree(uid: number, nowMs: number, rng: () => number): void {
        const item = this.inv.items.get(uid);
        if (!item) return;
        for (const childUid of [...item.contents].reverse()) {
            this.timeDegradeTree(childUid, nowMs, rng);
            const child = this.inv.items.get(childUid);
            if (child && child.durability <= 0) this.replaceDegradedWorld(childUid, 0, false, rng);
        }
        for (const compUid of [...item.components].reverse()) this.timeDegradeTree(compUid, nowMs, rng);
        const self = this.inv.items.get(uid);
        if (!self) return;
        if (self.lastDegradeMs == null) {
            self.lastDegradeMs = nowMs;
            return;
        }
        const elapsed = (nowMs - self.lastDegradeMs) / 3600000;
        let nd = self.durability - self.def.degradePerHour * elapsed;
        if (!Number.isFinite(nd)) nd = 1;
        if (nd <= 0) nd = 0;
        self.durability = nd;
        if (self.def.chargeProfileIds.length > 0) {
            if (elapsed !== 0) {
                dischargeInstance(this.data, this.inv, uid, 0, elapsed, 0, self.equipped, (m) => this.noteWorldUnsupported(m));
            }
        }
        if (this.inv.items.has(uid)) self.lastDegradeMs = nowMs;
    }

    // GUIInventory.AddItemToSlot (lines 2093-2134): socket if possible, else default into
    // slot's socketed container (ground 93.4 for slot 200, active ItemCamp for slot 208).
    private addItemToSlotLike(uid: number, slotIndex: number, hexKey: string): boolean {
        if (!this.inv.items.has(uid)) return false;
        if (slotIndex === 200) {
            const g = this.inv.groundContainer(hexKey, true)!;
            return this.inv.moveToContainer(uid, g.uid, { auto: true }).ok;
        }
        const fit = this.inv.fitSocketSlot(uid, slotIndex);
        if (fit.result === GUIFIT_CAN_SOCKET || fit.result === GUIFIT_CAN_SOCKET_SWAP) {
            if (this.inv.moveToSlot(uid, slotIndex).ok) return true;
        }
        const top = this.inv.topItemInSlot(slotIndex);
        if (top && top.uid !== uid) return this.inv.moveToContainer(uid, top.uid, { auto: true }).ok;
        return false;
    }

    // ItemInstance.ReplaceDegradedItem + GetDegradedItems (lines 1038-1148): treasure at
    // degradeTreasureIds[index] plus existing contents (moved, never cloned away), surviving
    // components and re-degraded broken components. Old slot first, then DropItem ground/camp overflow.
    replaceDegradedWorld(uid: number, degradeIndex: number, propFlag: boolean, rng: () => number): boolean {
        void propFlag;
        const item = this.inv.items.get(uid);
        if (!item) return false;
        const hexKey = this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey();
        const oldParentUid = item.parentUid;
        let panelSlot: number | null = item.slotIndex;
        if (panelSlot == null && item.parentUid != null) panelSlot = this.inv.effectivePlayerSlot(item.parentUid);

        const childUids = [...item.contents];
        for (const cu of childUids) this.inv.unsocketToLoose(cu);

        const compItems: number[] = [];
        for (const cu of [...item.components]) {
            const comp = this.inv.items.get(cu);
            if (!comp) continue;
            this.inv.detachComponent(cu);
            if (comp.durability > 0) {
                compItems.push(cu); // preserve surviving component identity
            } else {
                const loot = generateTreasureLoot(this.data, this.inv, comp.def.degradeTreasureIds[degradeIndex] ?? 0, {
                    roll: rng,
                    onUnsupported: (m) => this.noteWorldUnsupported(m),
                });
                compItems.push(...loot.allTopUids);
                this.inv.consumeInstance(cu);
            }
        }

        const loot = generateTreasureLoot(this.data, this.inv, item.def.degradeTreasureIds[degradeIndex] ?? 0, {
            roll: rng,
            onUnsupported: (m) => this.noteWorldUnsupported(m),
        });
        if (item.slotIndex != null) this.inv.unsocketToLoose(uid);
        this.inv.consumeInstance(uid);

        const replacements = [...loot.allTopUids, ...childUids, ...compItems];
        for (const ru of replacements) {
            if (!this.inv.items.has(ru)) continue;
            let placed = false;
            if (panelSlot != null) placed = this.addItemToSlotLike(ru, panelSlot, hexKey);
            if (!placed && oldParentUid != null && this.inv.items.has(oldParentUid)) {
                placed = this.inv.moveToContainer(ru, oldParentUid, { auto: true }).ok;
            }
            if (!placed) {
                const r = this.campService.dropItemOverflowChain(ru, this.campHexRef());
                if (!r.ok) this.noteWorldUnsupported(`损坏替换物 uid=${ru} 无法放入地面或营地，已保留在未放置列表`);
            }
        }
        return true;
    }

    // Full snapshot of mutable world/medical/inventory/wound state for isolated probes.
    captureWorldForProbe() {
        return {
            inv: this.inv.captureState(),
            med: this.captureMedicalState(),
            wounds: this.wounds.captureState(),
            date: { ...this.date },
            world: this.world ? {
                movesLeft: this.world.movesLeft,
                reserveRemaining: this.world.reserveRemaining,
                asleep: this.world.asleep,
                hoursSlept: this.world.hoursSlept,
                resting: this.world.resting,
                floatyText: this.world.floatyText,
                detectionLevel: this.world.detectionLevel,
                sleepQualityOverride: this.world.sleepQualityOverride,
                sleepQualityManual: (this.world as unknown as { sleepQualityManual: unknown }).sleepQualityManual ? JSON.parse(JSON.stringify((this.world as unknown as { sleepQualityManual: unknown }).sleepQualityManual)) : null,
                turns: this.world.turns,
                weather: this.world.weather ? { ...this.world.weather } : null,
            } : null,
        };
    }

    restoreWorldForProbe(snap: ReturnType<EncounterEngine['captureWorldForProbe']>): void {
        this.inv.restoreState(snap.inv);
        this.restoreMedicalState(snap.med);
        this.wounds.restoreState(snap.wounds);
        Object.assign(this.date, snap.date);
        if (this.world && snap.world) {
            Object.assign(this.world, {
                movesLeft: snap.world.movesLeft,
                reserveRemaining: snap.world.reserveRemaining,
                turns: snap.world.turns,
                weather: snap.world.weather ? { ...snap.world.weather } : null,
            });
            (this.world as unknown as { sleepQualityManual: unknown }).sleepQualityManual = snap.world.sleepQualityManual ? JSON.parse(JSON.stringify(snap.world.sleepQualityManual)) : null;
            this.world.restoreSleepFlags(snap.world);
            this.world.detectionLevel = snap.world.detectionLevel;
            this.world.setSleepQualityOverride(snap.world.sleepQualityOverride);
            this.world.onExternalConditionsChanged();
            this.world.updateStatus();
        }
    }

    canStageItemInCraft(uid: number): boolean {
        return this.getCraftSession().buildPoolCandidates().some((c) => c.uid === uid);
    }

    timeDegradeForProbe(uid: number, nowMs: number, rng: () => number = Math.random): number {
        this.timeDegradeTree(uid, nowMs, rng);
        return this.inv.items.get(uid)?.durability ?? 0;
    }

    // Creature.EndTurn lines 1028-1046: GetItems(true,true,false,true) top-level socketed items.
    onCreatureEquipAndTimeDegrade(hours: number, nowMs: number, rng: () => number): void {
        const roots: number[] = [];
        const seen = new Set<number>();
        for (const slotIndex of [...INV_SLOT_ORDER, ...WOUND_SLOT_IDS]) {
            for (const uid of this.inv.slotItems(slotIndex)) {
                if (!seen.has(uid)) { seen.add(uid); roots.push(uid); }
            }
        }
        let changedAny = false;
        for (const uid of roots) {
            const item = this.inv.items.get(uid);
            if (!item) continue;
            if (item.durability <= 0) {
                const prop82 = item.def.properties.includes(82);
                this.replaceDegradedWorld(uid, 1, prop82, rng);
                changedAny = true;
            } else {
                this.equipDegradeTree(uid, hours);
                const prop83 = item.durability <= 0 && item.def.properties.includes(83);
                this.timeDegradeTree(uid, nowMs, rng);
                const after = this.inv.items.get(uid);
                if (after && after.durability <= 0) {
                    this.replaceDegradedWorld(uid, 0, prop83, rng);
                    changedAny = true;
                }
                changedAny = true;
            }
        }
        if (changedAny) {
            // Possess conditions may have changed from replaced items.
            this.inv.syncPossessConditions();
            this.onInventoryChanged();
        }
    }

    // EndDMTurn lines 1456-1475: visible hexes' ground contents + m_vCampItems contents.
    onEndDMTurnTimeDegrade(rng: () => number = Math.random): void {
        if (!this.world) return;
        const nowMs = this.gameNowMs();
        const uids: number[] = [];
        const seen = new Set<number>();
        for (const tile of this.world.visibleTiles) {
            const key = `${tile.col},${tile.row}`;
            const ground = this.inv.groundContainer(key, false);
            if (ground && ground.contents.length > 0) {
                for (const cu of ground.contents) if (!seen.has(cu)) { seen.add(cu); uids.push(cu); }
            }
            for (const campUid of this.inv.tileCamps.get(tile.index) ?? []) {
                const camp = this.inv.items.get(campUid);
                if (!camp) continue;
                for (const cu of camp.contents) if (!seen.has(cu)) { seen.add(cu); uids.push(cu); }
            }
        }
        for (const uid of uids) {
            const item = this.inv.items.get(uid);
            if (!item) continue;
            this.timeDegradeTree(uid, nowMs, rng);
            const after = this.inv.items.get(uid);
            if (after && after.durability <= 0) this.replaceDegradedWorld(uid, 0, false, rng);
        }
        this.inv.syncPossessConditions();
        if (this.craftSession?.open) this.craftSession.checkRecipe();
    }

    // AlignPlayerToHex lines 2147-2160: ground + all camp contents on current hex TimeDegrade.
    onMoveTimeDegrade(rng: () => number = Math.random): void {
        if (!this.world) return;
        const nowMs = this.gameNowMs();
        const uids: number[] = [];
        const ground = this.inv.groundContainer(`${this.world.currentHex.col},${this.world.currentHex.row}`, false);
        if (ground) uids.push(...ground.contents);
        for (const campUid of this.inv.tileCamps.get(this.world.currentHex.index) ?? []) {
            const camp = this.inv.items.get(campUid);
            if (camp) uids.push(...camp.contents);
        }
        for (const uid of uids) {
            const item = this.inv.items.get(uid);
            if (!item) continue;
            this.timeDegradeTree(uid, nowMs, rng);
            const after = this.inv.items.get(uid);
            if (after && after.durability <= 0) this.replaceDegradedWorld(uid, 0, false, rng);
        }
        this.inv.syncPossessConditions();
    }

    useItemNew(uid: number, targetSlot: number, opts: { rng?: () => number } = {}): UseOutcome {
        return this.itemUse.useItemNew(uid, targetSlot, opts);
    }

    dressWound(uid: number, woundId: number): DressOutcome {
        return this.itemUse.dressWound(uid, woundId);
    }

    undressWoundToGround(uid: number): ReturnType<ItemUseSystem['undressWoundToGround']> {
        return this.itemUse.undressWoundToGround(uid, this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey());
    }

    private onInventoryChanged(): void {
        this.checkCarriedRecipeHints();
        if (this.world) {
            this.world.onExternalConditionsChanged();
            this.world.updateStatus();
        }
    }

    private onWoundsChanged(): void {
        // Vitals are read dynamically by WorldSession; UpdateStatus is called by
        // the caller at the proper point in Creature.EndTurn / event effects.
    }

    // WorldHost helpers for item instances / wounds
    get equipment(): { id: string; slot: number }[] {
        return this.inv
            .carriedSlotsItems()
            .filter((i) => i.slotIndex != null)
            .map((i) => ({ id: i.defId, slot: i.slotIndex! }));
    }

    // ---- WorldHost / inventory helpers ----
    private hexKey(x = this.hex.x, y = this.hex.y): string {
        return `${x},${y}`;
    }

    get ground(): OwnedItem[] {
        return this.legacyGroundItems(this.hexKey());
    }

    legacyGroundItems(hexKey: string): OwnedItem[] {
        return this.inv
            .groundInstances(hexKey)
            .slice()
            .sort((a, b) => a.uid - b.uid)
            .map((i) => ({ id: i.defId, count: 1 }));
    }

    legacyPlayerItems(): OwnedItem[] {
        return this.inv
            .playerItemsRecursive()
            .slice()
            .sort((a, b) => a.uid - b.uid)
            .map((i) => ({ id: i.defId, count: 1 }));
    }

    groundFor(x: number, y: number): ItemInstance[] {
        return this.inv.groundInstances(`${x},${y}`);
    }

    groundTotalValue(x: number, y: number): number {
        let total = 0;
        for (const item of this.groundFor(x, y)) total += this.itemTotalValue(item.uid);
        return total;
    }

    inventorySnapshot(): ReturnType<InventorySystem['snapshot']> {
        return this.inv.snapshot();
    }

    woundsSnapshot(): ReturnType<WoundSystem['snapshot']> {
        return this.wounds.snapshot();
    }

    moveItemToSlot(uid: number, slotIndex: number) {
        return this.inv.moveToSlot(uid, slotIndex);
    }

    moveItemToGround(uid: number, hexKey?: string, opts: { x?: number; y?: number; auto?: boolean } = {}) {
        return this.inv.moveToSlotOrGround(uid, { type: 'ground', hexKey: hexKey ?? this.hexKey(), ...opts });
    }

    moveItemToContainer(uid: number, containerUid: number, opts: MoveToContainerOptions = {}) {
        return this.inv.moveToContainer(uid, containerUid, opts);
    }

    takeFromGroundAuto(uid: number) {
        return this.inv.takeFromGroundAuto(uid);
    }

    // BarterHex.BARTER_NONE=0, BARTER_BUYSELL=1, BARTER_SELL=2 (current hex).
    barterModeAtCurrentHex(): number {
        return this.world?.currentHex.barterTile ?? 0;
    }

    // ItemInstance.Description(): the shared UI description path; lazily
    // identifies when the player has the item's condition (skills included).
    itemDescription(uid: number): string {
        return this.inv.itemDescription(uid, (id) => (this.conditions.get(id) ?? 0) > 0);
    }

    // ItemInstance.Identified setter with stack propagation.
    setItemIdentified(uid: number, identified: boolean): boolean {
        return this.inv.setItemIdentified(uid, identified);
    }

    // ItemInstance.GetTotalValue (src/ItemInstance.as:613-643):
    // fMonetaryValue * durability, alt value when Identified && strDescAlt != "",
    // plus direct contents recursively and (when full=true) m_vStack members.
    private baseItemValue(item: ItemInstance): number {
        let durability = item.durability;
        if (Number.isNaN(durability)) {
            durability = 1;
            item.durability = 1;
        }
        const base = item.identified && item.def.descAlt !== '' ? item.def.monetaryValueAlt : item.def.monetaryValue;
        return base * durability;
    }

    // A single unit's GetTotalValue() without expanding stack siblings; port
    // container contents store every stack unit separately, so summing each
    // direct child once matches AS3 GetItems()+parentContainer filtering.
    private ownItemTotalValue(uid: number): number {
        const item = this.inv.items.get(uid);
        if (!item) return 0;
        let value = this.baseItemValue(item);
        for (const childUid of item.contents) {
            const child = this.inv.items.get(childUid);
            if (child && child.parentUid === uid) value += this.ownItemTotalValue(childUid);
        }
        return value;
    }

    itemTotalValue(uid: number, full = true): number {
        const item = this.inv.items.get(uid);
        if (!item) return 0;
        if (!full) return this.baseItemValue(item);
        let value = this.ownItemTotalValue(uid);
        const group = this.inv.stackGroupUids(uid);
        if (group.length > 1 && this.inv.stackLeaderUid(uid) === uid) {
            for (const memberUid of group) {
                if (memberUid !== uid) value += this.ownItemTotalValue(memberUid);
            }
        }
        return value;
    }

    private selectedBarterUids(uid: number, options: { wholeStack?: boolean; count?: number }): number[] {
        const group = this.inv.stackGroupUids(uid);
        if (group.length === 0) return this.inv.items.has(uid) ? [uid] : [];
        let count = 1;
        if (options.count != null && Number.isFinite(options.count)) {
            count = Math.max(1, Math.min(group.length, Math.trunc(options.count)));
        } else if (options.wholeStack) {
            count = group.length;
        }
        if (count >= group.length) return [...group];
        const ordered = [uid, ...group.filter((u) => u !== uid)];
        return ordered.slice(0, count);
    }

    // Shop transaction price for the selected single unit / stack group:
    // each selected unit contributes its GetTotalValue() (base + contents);
    // wholeStack sums every m_vStack member exactly like AS3 GetTotalValue().
    barterPriceFor(uid: number, options: { wholeStack?: boolean; count?: number } = {}): number {
        let total = 0;
        for (const selectedUid of this.selectedBarterUids(uid, options)) total += this.ownItemTotalValue(selectedUid);
        return total;
    }

    private barterTransaction<T extends { ok: boolean; reason?: string; message?: string; price?: number }>(
        action: (rollback: (reason: string, message: string) => T) => T,
        options: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail' } = {},
    ): T {
        const worldBefore = this.world ? this.world.captureCombatWorldSnapshot() : null;
        const invBefore = this.inv.captureState();
        const moneyBefore = this.money;
        const tile = this.world?.currentHex;
        const barterBefore = tile?.barterTile ?? 0;
        const messagesBefore = this.messages.map((m) => ({ ...m }));
        let committed = false;
        const rollback = (reason: string, message: string): T => {
            if (worldBefore && this.world) this.world.restoreCombatWorldSnapshot(worldBefore);
            else {
                this.inv.restoreState(invBefore);
                this.money = moneyBefore;
            }
            if (tile) tile.barterTile = barterBefore;
            this.messages.splice(0, this.messages.length, ...messagesBefore.map((m) => ({ ...m })));
            committed = false;
            return { ok: false, reason, message, price: 0 } as T;
        };
        try {
            const result = action(rollback);
            if (!result.ok) return result;
            if (options.fault === 'capacity-fail') throw Error('交易容量失败（故障注入）');
            if (options.fault === 'validate-fail') throw Error('交易校验失败（故障注入）');
            if (options.fault === 'apply-throw') throw Error('交易 apply 异常（故障注入）');
            committed = true;
            return result;
        } catch (error) {
            if (committed) throw error;
            return rollback('transaction-failed', error instanceof Error ? error.message : String(error));
        }
    }

    // Sell a carried item/stack to the shop ground (BarterHex mode 1 only).
    sellItemToShop(uid: number, dest?: { x?: number; y?: number }, options: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail'; wholeStack?: boolean; count?: number } = {}): {
        ok: boolean; reason?: string; message?: string; price: number; uid: number; uids?: number[]; count?: number;
    } {
        const mode = this.barterModeAtCurrentHex();
        return this.barterTransaction((rollback) => {
            const item = this.inv.items.get(uid);
            if (!item) return rollback('missing-item', '物品不存在。');
            if (mode === 0) return rollback('not-barter', '当前地块不是商店。');
            if (mode !== 1) return rollback('shop-not-buying', '该商店只出售商品，不收购物品。');
            const selected = this.selectedBarterUids(uid, options);
            if (selected.length === 0) return rollback('missing-item', '物品不存在。');
            const loc = this.inv.locationOf(uid);
            if (loc.kind === 'container' && loc.hexKey === this.hexKey()) {
                return rollback('already-ground', '物品已在地面上。');
            }
            const carried = new Set(this.inv.playerItemsRecursive().map((it) => it.uid));
            if (selected.some((u) => !carried.has(u))) {
                return rollback('not-carried', '只能出售携带在身上的物品。');
            }
            const price = this.barterPriceFor(uid, options);
            const ground = this.inv.groundContainer(this.hexKey(), true);
            if (!ground) return rollback('no-ground', '无法访问商店地面容器。');
            const moveOpts = { wholeStack: options.wholeStack, count: options.count };
            let outcome;
            if (dest && (dest.x != null || dest.y != null)) {
                outcome = this.inv.moveToContainer(uid, ground.uid, { x: dest.x ?? 0, y: dest.y ?? 0, auto: false, ...moveOpts });
            } else if (options.wholeStack || options.count != null) {
                outcome = this.inv.moveToContainer(uid, ground.uid, { auto: true, ...moveOpts });
            } else {
                const placed = this.inv.placeManyAuto(ground.uid, [uid], { allowSub: true });
                if (placed.unplaced.length > 0) {
                    return rollback('no-space', '商店地面容量不足，无法出售该物品。');
                }
                outcome = { ok: placed.placed.includes(uid) };
            }
            if (!outcome.ok) return rollback('move-failed', '无法将物品放到商店地面。');
            const groundUid = ground.uid;
            const movedAll = selected.every((u) => {
                const moved = this.inv.items.get(u);
                return !!moved && moved.parentUid === groundUid && !moved.unplaced;
            });
            if (!movedAll) return rollback('move-failed', '无法将物品放到商店地面。');
            this.money += price;
            return {
                ok: true, price, uid, uids: selected, count: selected.length,
                message: `已出售 ${item.def.name}，获得 ${price.toFixed(2)}。`,
            };
        }, options);
    }

    // Buy an item/stack from the shop ground into the player's inventory (mode 1 or 2).
    buyItemFromShop(uid: number, dest?: { type: 'slot'; slotIndex: number } | { type: 'container'; containerUid: number; x?: number; y?: number; auto?: boolean },
        options: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail'; wholeStack?: boolean; count?: number } = {}): {
        ok: boolean; reason?: string; message?: string; price: number; uid: number; uids?: number[]; count?: number;
    } {
        const mode = this.barterModeAtCurrentHex();
        return this.barterTransaction((rollback) => {
            const item = this.inv.items.get(uid);
            if (!item) return rollback('missing-item', '物品不存在。');
            if (mode === 0) return rollback('not-barter', '当前地块不是商店。');
            const ground = this.inv.groundContainer(this.hexKey(), false);
            if (!ground) return rollback('not-shop-stock', '只能购买商店地面上的商品。');
            const selected = this.selectedBarterUids(uid, options);
            if (selected.length === 0) return rollback('missing-item', '物品不存在。');
            for (const selectedUid of selected) {
                const loc = this.inv.locationOf(selectedUid);
                if (!(loc.kind === 'container' && loc.hexKey === this.hexKey() && loc.containerUid === ground.uid)) {
                    return rollback('not-shop-stock', '只能购买商店地面上的商品。');
                }
            }
            const price = this.barterPriceFor(uid, options);
            if (this.money < price) return rollback('insufficient-money', `货币不足，需要 ${price.toFixed(2)}。`);
            const moveOpts = { wholeStack: options.wholeStack, count: options.count };
            let outcome;
            if (dest?.type === 'slot') {
                outcome = this.inv.moveToSlot(uid, dest.slotIndex, moveOpts);
            } else if (dest?.type === 'container') {
                outcome = this.inv.moveToContainer(uid, dest.containerUid, { x: dest.x, y: dest.y, auto: dest.auto ?? false, ...moveOpts });
            } else {
                outcome = this.inv.takeFromGroundAuto(uid, moveOpts);
                if (!outcome.ok) {
                    for (const carried of this.inv.carriedSlotsItems()) {
                        if (!carried.def.capacities.length) continue;
                        outcome = this.inv.moveToContainer(uid, carried.uid, { auto: true, ...moveOpts });
                        if (outcome.ok) break;
                    }
                }
            }
            if (!outcome.ok) return rollback(outcome.reason ?? 'no-space', outcome.message ?? '无法拿起该商品。');
            const movedAll = selected.every((u) => {
                const moved = this.inv.items.get(u);
                if (!moved) return false;
                const loc = this.inv.locationOf(u);
                return !(loc.kind === 'container' && loc.hexKey === this.hexKey() && loc.containerUid === ground.uid);
            });
            if (!movedAll) return rollback('no-space', '无法拿起该商品。');
            this.money -= price;
            return {
                ok: true, price, uid, uids: selected, count: selected.length,
                message: `已购买 ${item.def.name}，花费 ${price.toFixed(2)}。`,
            };
        }, options);
    }

    debugSpawnGroundItem(defId: string, count = 1, hexKey?: string) {
        return this.inv.addGeneratedToGround(hexKey ?? this.hexKey(), defId, count);
    }

    debugConsumeInstance(uid: number): { ok: boolean; failure: { operation: string; uid: number; reason: string; message: string } | null } {
        const ok = this.inv.consumeInstance(uid);
        return { ok, failure: this.inv.lastFailure ? { ...this.inv.lastFailure } : null };
    }

    debugRemoveByDefId(id: string, opts: { scope?: 'player' | 'ground'; hexKey?: string; count?: number; uid?: number }) {
        return this.inv.removeByDefIdDetailed(id, opts);
    }

    debugEnterEncounterForTest(id: number, selectedForRemoval: { id: string; count: number; uid?: number; key?: string }[]) {
        this.enterEncounter(id, { selectedForRemoval });
    }

    captureMedicalState() {
        return {
            conditions: [...this.conditions.entries()],
            startMs: [...this.conditionStartMs.entries()],
            immunities: [...this.immunities],
            vitals: { ...this.vitals },
            vitalsBase: { ...this.vitalsBase },
            money: this.money,
            morale: this.morale,
            alive: this.alive,
            deathReason: this.deathReason,
            startDate: { ...this.startDate },
            gameStats: this.gameStats ? JSON.parse(JSON.stringify(this.gameStats)) : null,
            gameOver: this.gameOver ? JSON.parse(JSON.stringify(this.gameOver)) : null,
            messages: [...this.messages],
            unsupported: [...this.unsupported],
            unsupportedWorld: [...this.unsupportedWorld],
            worldMovesLeft: this.world ? this.world.movesLeft : null,
            worldSleep: this.world ? { asleep: this.world.asleep, hoursSlept: this.world.hoursSlept, resting: this.world.resting } : null,
            woundAudit: this.wounds.captureAuditState(),
        };
    }

    restoreMedicalState(snap: unknown): void {
        const s = snap as ReturnType<EncounterEngine['captureMedicalState']>;
        this.conditions.clear();
        for (const [k, v] of s.conditions) this.conditions.set(k, v);
        this.conditionStartMs.clear();
        for (const [k, v] of s.startMs) this.conditionStartMs.set(k, v);
        this.immunities.clear();
        for (const v of s.immunities) this.immunities.add(v);
        Object.assign(this.vitals, s.vitals);
        Object.assign(this.vitalsBase, s.vitalsBase);
        this.money = s.money;
        this.morale = s.morale;
        this.alive = s.alive;
        this.deathReason = s.deathReason;
        if (s.startDate) Object.assign(this.startDate, s.startDate);
        this.gameStats = s.gameStats ? JSON.parse(JSON.stringify(s.gameStats)) : null;
        this.gameOver = s.gameOver ? JSON.parse(JSON.stringify(s.gameOver)) : null;
        this.messages.splice(0, this.messages.length, ...s.messages);
        this.unsupported.splice(0, this.unsupported.length, ...s.unsupported);
        this.unsupportedWorld.splice(0, this.unsupportedWorld.length, ...s.unsupportedWorld);
        if (this.world && s.worldMovesLeft != null) this.world.movesLeft = s.worldMovesLeft;
        if (this.world && s.worldSleep) this.world.restoreSleepFlags(s.worldSleep);
        this.wounds.restoreAuditState(s.woundAudit);
    }

    // ---- Stage 7 medical / probe test helpers (real engine paths, no fake state) ----
    debugUseItemNew(uid: number, targetSlot: number, options: { fault?: 'apply-throw' | 'validate-fail' } = {}): UseOutcome {
        return this.itemUse.useItemNew(uid, targetSlot, { rng: Math.random, fault: options.fault });
    }

    debugDressWound(uid: number, woundId: number): DressOutcome {
        return this.itemUse.dressWound(uid, woundId);
    }

    debugUndressWoundToGround(uid: number) {
        return this.undressWoundToGround(uid);
    }

    canUseItemOnSlot(uid: number, targetSlot: number): boolean {
        return this.itemUse.canUseOnSlot(uid, targetSlot);
    }

    preflightUseItem(uid: number, targetSlot: number) {
        return this.itemUse.preflightUse(uid, targetSlot);
    }

    debugCanUseOnSlot(uid: number, targetSlot: number): boolean {
        return this.canUseItemOnSlot(uid, targetSlot);
    }

    debugCreateItemForTest(defId: string, count = 1): number[] {
        return this.inv.createInstance(defId, count).map((i) => i.uid);
    }

    debugStartingEquipmentAudit() {
        const audit = auditPlayerStartingEquipment(this.data, this.inv);
        return {
            ...audit,
            rollsConsumed: this.startingEquipment?.rollsConsumed ?? null,
            rollTrace: this.startingEquipment ? [...this.startingEquipment.rollTrace] : [],
            definitions: PLAYER_STARTING_EQUIPMENT.map((spec) => {
                const def = this.data.items.get(spec.defId);
                return {
                    defId: spec.defId,
                    slot: spec.slot,
                    name: def?.name ?? '',
                    exists: !!def,
                    durability: def?.durability ?? null,
                    equipConditions: def ? def.equipConditions.map((entry) => ({ ...entry })) : [],
                    treasureId: def?.treasureId ?? null,
                    componentId: def?.componentId ?? null,
                    resolution: def ? 'known' : 'unsupported',
                };
            }),
        };
    }

    debugStartingEquipmentTransactionForTest(options: {
        rolls?: number[];
        fault?: 'apply-throw' | 'validate-fail';
        overrides?: { removeItem?: string; removeSlot?: number };
    } = {}) {
        const conditions = new Map<number, number>();
        const temp = new InventorySystem((id) => this.data.items.get(id), {
            addCondition: (id) => { conditions.set(id, (conditions.get(id) ?? 0) + 1); },
            removeCondition: (id) => {
                const cur = conditions.get(id) ?? 0;
                if (cur <= 1) conditions.delete(id);
                else conditions.set(id, cur - 1);
            },
            message: () => {},
            noteUnsupported: () => {},
            onInventoryChanged: () => {},
        });
        const rolls = [...(options.rolls ?? [])];
        const result = applyPlayerStartingEquipment(this.data, temp, {
            roll: () => rolls.length > 0 ? rolls.shift()! : 0.5,
            fault: options.fault,
            overrides: options.overrides,
            captureConditions: () => new Map(conditions),
            restoreConditions: (snapshot) => {
                const snap = snapshot as Map<number, number>;
                conditions.clear();
                for (const [id, count] of snap) conditions.set(id, count);
            },
        });
        return {
            result,
            inventory: temp.capturePlainState(),
            conditions: [...conditions.entries()].sort((a, b) => a[0] - b[0]),
            rollsRemaining: rolls.length,
        };
    }

    debugSetWoundFieldsForTest(woundId: number, patch: { cut?: number; blunt?: number; bleed?: number; infection?: number; pain?: number; staunched?: boolean }): boolean {
        const w = this.wounds.getWound(woundId);
        if (!w) return false;
        const before = this.wounds.auditStateOf(w);
        if (patch.cut !== undefined) w.cut = patch.cut;
        if (patch.blunt !== undefined) w.blunt = patch.blunt;
        if (patch.bleed !== undefined) w.bleed = patch.bleed;
        if (patch.infection !== undefined) w.infection = patch.infection;
        if (patch.pain !== undefined) w.pain = patch.pain;
        if (patch.staunched !== undefined) w.staunched = patch.staunched;
        w.healed = !(w.cut > 0 || w.blunt > 0 || (!w.staunched && w.bleed > 0) || w.infection > 0 || w.pain > 0);
        this.wounds.recordExternalMutation(w, 'debug-set-fields', before, { ...patch });
        this.onWoundsChanged();
        if (this.world) this.world.updateStatus();
        return true;
    }

    debugWoundEndTurnOneForTest(woundId: number, hours = 1, rng?: () => number): { bloodLoss: number; immuneLoss: number; healed: boolean } | null {
        const w = this.wounds.getWound(woundId);
        if (!w) return null;
        const res = this.wounds.endTurnOne(w, hours, this.gameNowMs(), rng ?? Math.random);
        if (this.world) this.world.updateStatus();
        return res;
    }

    debugSocketItemDefOnWoundForTest(defId: string, woundId: number): { ok: boolean; uid?: number; message?: string } {
        const created = this.inv.createInstance(defId, 1);
        if (created.length === 0) return { ok: false, message: '物品定义不存在 ' + defId };
        const inst = created[0];
        // Direct SocketItem on wound slot: use inventory moveToSlot so equip conditions
        // apply to creature and wound exactly like SocketItem.
        const res = this.inv.moveToSlot(inst.uid, woundId);
        if (!res.ok) {
            this.inv.discardGenerated([inst.uid]);
            return { ok: false, message: res.message };
        }
        if (this.world) this.world.updateStatus();
        return { ok: true, uid: inst.uid };
    }

    debugItemUseForTest(itemId: string, slotIndex: number, useItemOnly = false): { ok: boolean; uid: number; message?: string } {
        const created = this.inv.createInstance(itemId, 1);
        if (created.length === 0) return { ok: false, uid: 0, message: '物品定义不存在 ' + itemId };
        const inst = created[0];
        if (useItemOnly) {
            // Direct GUIInventorySlot.UseItem / GUIInventoryWound.UseItem without consumption (probe calls).
            if (slotIndex >= 100 && slotIndex <= 116 && this.wounds.getWound(slotIndex)) {
                this.wounds.useItemOnWound(this.wounds.getWound(slotIndex)!, inst.def.useConditions);
            } else {
                this.wounds.useItemOnCreatureSlot(inst.def.useConditions, slotIndex);
            }
            // Probe GetItem instances are never placed anywhere; remove cleanly from tracking.
            this.inv.discardGenerated([inst.uid]);
            this.afterConditionBatch();
            return { ok: true, uid: inst.uid };
        }
        // Place on ground so it has a real location, then run UseItemNew (consumes/degrades it).
        const g = this.inv.groundContainer(this.hexKey(), true)!;
        this.inv.moveToContainer(inst.uid, g.uid, { auto: true });
        const r = this.itemUse.useItemNew(inst.uid, slotIndex);
        return { ok: r.ok, uid: inst.uid, message: r.message };
    }

    afterMedicalChangeForProbe(): void {
        this.afterMedicalChange();
    }

    debugRestockShopsForTest(rolls: number[] = [], options: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail' } = {}) {
        if (!this.world) return null;
        const queue = [...rolls];
        return this.world.restockShops(() => queue.shift() ?? 0.5, options);
    }

    debugAdvanceWorldTurnsForTest(hours: number): void {
        this.initWorld().advanceTurnForTest(hours);
        if (this.world) this.world.updateStatus();
    }

    debugAdvanceDateHoursForTest(hours: number): void {
        const ms = this.gameNowMs() + hours * 3600000;
        const d = new Date(ms);
        const hour = d.getUTCHours() + d.getUTCMinutes() / 60 +
            d.getUTCSeconds() / 3600 + d.getUTCMilliseconds() / 3600000;
        this.date = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour };
    }

    debugUpdateOneConditionForProbe(id: number, nowMs: number, rng: () => number): void {
        this.condEngine.updateOneForProbe(id, nowMs, rng);
        this.afterConditionBatch();
    }

    debugTimedConditionUpdateForTest(elapsedHours: number, rng?: () => number): { expired: number[]; transitioned: number[] } {
        const res = this.condEngine.updateAll(this.gameNowMs() + elapsedHours * 3600000, rng ?? Math.random);
        this.afterConditionBatch();
        return res;
    }

    debugConditionRemainingHours(id: number): number | null {
        const start = this.conditionStartMs.get(id);
        const def = this.data.conditions.get(id);
        if (start == null || !def || !this.conditions.has(id)) return null;
        return def.duration - (this.gameNowMs() - start) / 3600000;
    }

    debugDamageWoundForTest(woundId: number, blunt: number, cut: number, rng?: () => number): boolean {
        const w = this.wounds.getWound(woundId);
        if (!w) return false;
        this.wounds.damageOnSlot(w, blunt, cut, rng ?? Math.random, { param6: true });
        if (this.world) this.world.updateStatus();
        return true;
    }

    debugSpawnFullItemForTest(defId: string, placeOnGround = true, hexKey?: string): number[] {
        const uids: number[] = [];
        for (let i = 0; i < 1; i++) {
            const r = spawnFullItem(this.data, this.inv, defId, { roll: Math.random });
            if (r.uid != null) uids.push(r.uid);
        }
        if (placeOnGround && uids.length > 0) {
            const hk = hexKey ?? (this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey());
            const ground = this.inv.groundContainer(hk, true)!;
            const res = this.inv.placeManyAuto(ground.uid, uids, { allowSub: false });
            for (const u of res.unplaced) this.inv.markUnplaced(u);
        }
        this.checkCarriedRecipeHints();
        return uids;
    }

    debugSetSunlightEnv(bOvercast: boolean, timeOfDay: number): void {
        if (!this.world) return;
        if (this.world.weather) this.world.weather.bOvercast = bOvercast;
        this.world.timeOfDay = timeOfDay;
        this.world.updateStatus();
    }

    debugLearnRecipe(id: number): void {
        this.learnRecipe(id);
    }

    debugFindUnknownHintForTest(): { itemId: string; recipeId: number; name: string } | null {
        for (const id of [...this.data.recipeHintIds].sort((a, b) => a - b)) {
            const r = this.data.recipes.get(id);
            if (!r || r.hiddenId > 0 || r.consumed.size === 0) continue;
            if (!this.knownRecipeIds.includes(r.id) && this.data.items.get(`9.${id}`)) {
                return { itemId: `9.${id}`, recipeId: r.id, name: r.name };
            }
        }
        return null;
    }

    debugSetItemDurabilityForTest(uid: number, durability: number): boolean {
        const it = this.inv.items.get(uid);
        if (!it) return false;
        it.durability = durability;
        if (this.world) this.world.updateStatus();
        return true;
    }

    debugSetItemIdentifiedForTest(uid: number, identified: boolean): boolean {
        return this.inv.setItemIdentified(uid, identified);
    }

    debugCraftConfirm(options: { fault?: 'apply-throw' | 'validate-fail' } = {}) {
        return this.getCraftSession().confirmCraft(options);
    }

    debugCraftAddKey(key: string) {
        return this.getCraftSession().addToIngredients(key);
    }

    debugCraftQuick(recipeId: number) {
        return this.getCraftSession().quickRecipe(recipeId);
    }

    debugInventoryInvariants(): string[] {
        return this.inv.checkInvariants();
    }

    debugMoveItemToContainer(uid: number, containerUid: number, opts: MoveToContainerOptions = {}) {
        return this.inv.moveToContainer(uid, containerUid, opts);
    }

    debugMoveItemToSlot(uid: number, slotIndex: number, opts: MoveToSlotOptions = {}) {
        return this.inv.moveToSlot(uid, slotIndex, opts);
    }

    debugRotateItem(uid: number, delta = 90, opts: { wholeStack?: boolean } = {}) {
        return this.inv.rotateItem(uid, delta, opts);
    }

    debugSetItemRotation(uid: number, rotation: number, opts: { wholeStack?: boolean } = {}) {
        return this.inv.setItemRotation(uid, rotation, opts);
    }

    debugCanStackOnItem(movingUid: number, targetUid: number): number {
        return this.inv.canStackOnItem(movingUid, targetUid);
    }

    debugStackGroup(uid: number) {
        const uids = this.inv.stackGroupUids(uid);
        const leaderUid = this.inv.stackLeaderUid(uid);
        const leader = this.inv.items.get(leaderUid);
        return {
            uids,
            count: uids.length,
            leaderUid,
            remainingCapacity: leader ? Math.max(0, leader.def.stackLimit - uids.length) : 0,
        };
    }

    debugStackCount(uid: number): number {
        return this.inv.stackCount(uid);
    }

    debugSplitStack(
        uid: number,
        count: number,
        dest?: { containerUid: number; x?: number; y?: number; auto?: boolean } | { slotIndex: number },
    ) {
        return this.inv.splitStack(uid, count, dest);
    }

    debugMergeStack(uid: number, targetUid: number) {
        return this.inv.mergeStack(uid, targetUid);
    }

    debugContainerFit(
        containerUid: number,
        uid: number,
        pos: { x: number; y: number } | null = null,
        opts: { movingUids?: number[]; rotations?: number } = {},
    ) {
        return this.inv.containerFitStackAware(containerUid, uid, pos, opts);
    }

    debugToolWearForTest(uid: number, durability: number, uses: number, hours: number) {
        const inst = this.inv.items.get(uid);
        if (!inst) return false;
        inst.durability = durability;
        applyToolWearAndDischarge(
            this.data,
            this.inv,
            uid,
            { uses, hours, hexes: 0 },
            this.hexKey(),
            this.playerName,
            Math.random,
            (m) => this.noteWorldUnsupported(m),
            (text, color) => this.message(text, color),
        );
        return true;
    }

    debugMoveItemToGround(uid: number, hexKey?: string, opts: { wholeStack?: boolean; count?: number; rotations?: number } = {}) {
        return this.inv.dropToGround(uid, hexKey ?? this.hexKey(), opts);
    }

    message(text: string, color = 0xffffff): void {
        if (text === '') return;
        this.messages.push({ text, color, alpha: 1 });
        if (this.messages.length > 40) this.messages.shift();
    }

    noteWorldUnsupported(text: string): void {
        if (!this.unsupportedWorld.includes(text)) this.unsupportedWorld.push(text);
    }

    captureUnsupported(): string[] {
        return [...this.unsupported];
    }

    restoreUnsupported(values: string[]): void {
        this.unsupported.splice(0, this.unsupported.length, ...values);
    }

    initWorld(): WorldSession {
        if (!this.world) this.world = new WorldSession(this);
        return this.world;
    }

    // ---- world action wrappers ----
    worldMove(tile: Parameters<WorldSession['movePlayer']>[0]): MoveResult {
        return this.initWorld().movePlayer(tile);
    }

    worldAddConditionForTest(id: number): void {
        this.addCondition(id);
    }

    worldRemoveConditionForTest(id: number): void {
        this.removeCondition(id);
    }

    private addOwned(list: OwnedItem[], id: string, count: number): void {
        const existing = list.find((item) => item.id === id);
        if (existing) existing.count += count;
        else list.push({ id, count });
    }

    private removeOwned(list: OwnedItem[], id: string, count: number): OwnedItem | null {
        const index = list.findIndex((item) => item.id === id && item.count > 0);
        if (index < 0) return null;
        const item = list[index];
        const removed = Math.min(count, item.count);
        item.count -= removed;
        if (item.count <= 0) list.splice(index, 1);
        return { id, count: removed };
    }

    activeConditions(): Set<number> {
        const active = new Set<number>();
        for (const [id, count] of this.conditions) if (count > 0) active.add(id);
        return active;
    }

    currentEncounter(): EncounterRow | null {
        return this.data.encounters.get(this.currentEvent) ?? null;
    }

    conditionsSatisfied(encounter: EncounterRow | undefined): boolean {
        if (!encounter) return false;
        if (this.money < encounter.price) return false;
        for (const cond of encounter.preconditions) {
            const present = (this.conditions.get(Math.abs(cond)) ?? 0) > 0;
            if (cond > 0 && !present) return false;
            if (cond < 0 && present) return false;
        }
        return true;
    }

    private noteUnsupported(message: string): void {
        if (!this.unsupported.includes(message)) this.unsupported.push(message);
    }

    private buildPool(encounter: EncounterRow): PoolEntry[] {
        const pool: PoolEntry[] = [];
        // GUIInventory.UpdateEncounterItems pool order:
        // treasure(nItemsID) + sprPlayer.GetItems(true,true,true,false) +
        // ground slot items + camp items + grpSkillSlot.GetItems().
        const generated = generateTreasure(this.data, encounter.itemsId);
        for (const item of generated) {
            const def = this.data.items.get(item.id);
            if (!def) continue;
            for (let i = 0; i < item.count; i++) {
                pool.push({ key: `treasure:${item.id}:${i}`, id: item.id, def, source: 'treasure' });
            }
        }
        for (const inst of this.inv.playerItemsRecursive()) {
            pool.push({ key: `inventory:${inst.uid}`, id: inst.defId, def: inst.def, source: 'inventory', uid: inst.uid });
        }
        for (const inst of this.inv.groundInstances(this.hexKey())) {
            pool.push({ key: `ground:${inst.uid}`, id: inst.defId, def: inst.def, source: 'ground', uid: inst.uid });
        }
        const hexIndex = this.world?.currentHex.index;
        if (hexIndex != null) {
            const seen = new Set<number>();
            const visitCamp = (uid: number) => {
                if (seen.has(uid)) return;
                seen.add(uid);
                const inst = this.inv.items.get(uid);
                if (!inst) return;
                pool.push({ key: `camp:${uid}`, id: inst.defId, def: inst.def, source: 'ground', uid });
                for (const child of inst.contents) visitCamp(child);
            };
            for (const campUid of this.inv.tileCamps.get(hexIndex) ?? []) visitCamp(campUid);
        }
        // grpSkillSlot.SocketedItem().GetItems() -> selected skill items in insertion order.
        for (const id of this.skills) {
            const def = this.data.items.get(id);
            if (def) pool.push({ key: `skill:${id}`, id, def, source: 'skill' });
        }
        return pool;
    }

    private poolRefs(pool: PoolEntry[]): ScavItemRef[] {
        return pool.map((entry) => ({
            key: entry.key,
            id: entry.id,
            def: entry.def,
            uid: entry.uid,
            isSkill: entry.source === 'skill',
            isToken: entry.source === 'treasure' || entry.source === 'skill',
            supply: entry.uid != null ? chargeSupplyForInstance(this.inv, entry.uid) : new Map(),
        }));
    }

    private selectedRefs(selectedItems: { id: string; desc?: string; uid?: number; key?: string }[]): ScavItemRef[] {
        const refs: ScavItemRef[] = [];
        for (let i = 0; i < selectedItems.length; i++) {
            const item = selectedItems[i];
            const poolEntry = item.key ? this.responsePool.find((entry) => entry.key === item.key) : undefined;
            const def = poolEntry?.def ?? this.data.items.get(item.id);
            if (!def) continue;
            const uid = item.uid ?? poolEntry?.uid;
            refs.push({
                key: poolEntry?.key ?? item.key ?? `selected:${i}:${item.id}`,
                id: item.id,
                def,
                uid,
                isSkill: poolEntry?.source === 'skill',
                isToken: poolEntry?.source === 'treasure' || poolEntry?.source === 'skill',
                supply: uid != null ? chargeSupplyForInstance(this.inv, uid) : new Map(),
            });
        }
        return refs;
    }

    private responseRuleCtx(active: Set<number>): { activeConditions: Set<number>; money: number; hasCondition: (id: number) => boolean } {
        return { activeConditions: active, money: this.money, hasCondition: (id) => active.has(id) };
    }

    private buildAvailableOptions(encounter: EncounterRow, pool: PoolEntry[], active: Set<number>): ResponseOption[] {
        const options: ResponseOption[] = [];
        const seen = new Set<string>();
        for (const option of buildResponseOptions(this.data, encounter.responses, this.poolRefs(pool), this.responseRuleCtx(active))) {
            if (seen.has(option.key)) continue;
            seen.add(option.key);
            options.push({
                key: option.key,
                id: option.id,
                def: option.ref.def,
                desc: option.desc,
                uid: option.ref.uid,
            });
        }
        return options;
    }

    private enterEncounter(id: number, opts: { initial?: boolean; selectedForRemoval?: { id: string; count: number; uid?: number; key?: string }[] } = {}): void {
        const encounter = this.data.encounters.get(id);
        if (!encounter) {
            this.noteUnsupported(`遭遇 ${id} 不在 encounters.xml 中`);
            this.leftFacility = true;
            this.currentEvent = 1;
            return;
        }
        if (encounter.type !== 0) {
            this.noteUnsupported(`事件 ${id}「${encounter.name}」类型 ${encounter.type} 未移植（仅实现普通类型 0）`);
        }
        // ApplyEncounter: teleport, price, then aConditions.
        let teleport: { x: number; y: number } | null = null;
        if (encounter.teleport.x !== 0 || encounter.teleport.y !== 0) {
            this.hex = { x: encounter.teleport.x, y: encounter.teleport.y };
            teleport = { ...this.hex };
            this.teleportTrail.push({ ...this.hex });
        }
        if (encounter.price !== 0) this.money -= encounter.price;

        const conditionsAdded: number[] = [];
        const conditionsRemoved: number[] = [];
        for (const value of encounter.conditionsRaw) {
            if (value > 1) {
                this.addCondition(value);
                conditionsAdded.push(value);
            } else if (value < -1) {
                this.removeCondition(-value);
                conditionsRemoved.push(-value);
            }
        }

        // UpdateEncounterItems: remove treasure (blank 3 for the opening chain)
        // plus selected response items when bRemoveUsed is set.
        const removedItems: OwnedItem[] = [];
        const failedRemovals: { id: string; count: number; reason: string; message: string }[] = [];
        const removeList: { id: string; count: number; uid?: number; key?: string }[] = generateTreasure(this.data, encounter.removeTreasureId);
        if (encounter.removeUsed && opts.selectedForRemoval) {
            for (const item of opts.selectedForRemoval) removeList.push({ id: item.id, count: item.count, uid: item.uid, key: item.key });
        }
        const groundKey = this.hexKey();
        const recordFailedRemoval = (id: string, count: number, reason: string, message: string) => {
            failedRemovals.push({ id, count, reason, message });
            this.noteUnsupported(`事件 ${id} 消耗物品失败(${reason}): ${message}`);
        };
        for (const item of removeList) {
            if (item.count <= 0 || !item.id.includes('.')) continue;
            // Response proxies generated from the encounter nItemsID treasure or
            // skill slot live only in the response panel; consuming them never
            // removes a same-id item from the player's inventory or ground.
            if (item.key && (item.key.startsWith('treasure:') || item.key.startsWith('skill:'))) continue;
            if (item.id.startsWith('12.') && this.leftFacility && this.world) {
                let campRemoved = 0;
                for (let k = 0; k < item.count; k++) {
                    if (this.campService.removeCampByDefId(item.id, this.campHexRef(), Math.random)) campRemoved++;
                }
                if (campRemoved > 0) {
                    removedItems.push({ id: item.id, count: campRemoved });
                    if (campRemoved >= item.count) continue;
                }
            }
            let remaining = item.count;
            if (item.uid != null) {
                // A response-selected instance is authoritative: if that uid
                // cannot be consumed, never fall back to another instance.
                const res = this.inv.removeByDefIdDetailed(item.id, { uid: item.uid });
                if (res.removed.length > 0) {
                    remaining -= res.removed.length;
                    removedItems.push({ id: item.id, count: res.removed.length });
                } else if (res.blocked) {
                    recordFailedRemoval(item.id, remaining, res.blocked.reason, res.blocked.message);
                    remaining = 0;
                }
                continue;
            }
            if (remaining > 0) {
                const res = this.inv.removeByDefIdDetailed(item.id, { scope: 'player', count: remaining });
                if (res.removed.length > 0) {
                    remaining -= res.removed.length;
                    removedItems.push({ id: item.id, count: res.removed.length });
                } else if (res.blocked) {
                    // The player's matching instance exists but cannot be
                    // consumed: reject atomically instead of removing a ground copy.
                    recordFailedRemoval(item.id, remaining, res.blocked.reason, res.blocked.message);
                    remaining = 0;
                }
            }
            if (remaining > 0) {
                const res = this.inv.removeByDefIdDetailed(item.id, { scope: 'ground', hexKey: groundKey, count: remaining });
                if (res.removed.length > 0) {
                    remaining -= res.removed.length;
                    removedItems.push({ id: item.id, count: res.removed.length });
                } else if (res.blocked) {
                    recordFailedRemoval(item.id, remaining, res.blocked.reason, res.blocked.message);
                    remaining = 0;
                }
            }
        }

        this.currentEvent = id;
        this.visited.push(id);

        // Pool + response options are built before m_vTreasure is added to ground
        // (source UpdateEncounterItems order).
        const active = this.activeConditions();
        this.responsePool = this.buildPool(encounter);
        this.availableOptions = this.buildAvailableOptions(encounter, this.responsePool, active);

        const rewards: OwnedItem[] = [];
        // UpdateEncounterItems reward generation (TreasureGroup.GenerateTreasure with
        // contents/wear/bNested rules) then placement into the ground cap box.
        if (!opts.initial) {
            const loot = generateTreasureLoot(this.data, this.inv, encounter.treasureId, {
                param1: false,
                roll: Math.random,
                onUnsupported: (m) => this.noteWorldUnsupported(m),
            });
            if (loot.allTopUids.length > 0) {
                const nonCampUids: number[] = [];
                const byId = new Map<string, number>();
                const addReward = (uid: number) => {
                    const defId = this.inv.items.get(uid)?.defId;
                    if (defId) byId.set(defId, (byId.get(defId) ?? 0) + 1);
                };
                for (const uid of loot.allTopUids) {
                    const inst = this.inv.items.get(uid);
                    if (!inst) continue;
                    if (inst.def.group === 12 && this.world) {
                        if (!this.campService.tryPlaceFoundCamp(uid)) {
                            throw Error(`遭遇奖励露营地 ${inst.def.name}(uid=${uid}) 无法放入当前地块营地（nCampItems 已达上限），已完整回滚`);
                        }
                        addReward(uid);
                    } else {
                        nonCampUids.push(uid);
                    }
                }
                if (nonCampUids.length > 0) {
                    const ground = this.inv.groundContainer(groundKey, true)!;
                    const placedRes = this.inv.placeManyAuto(ground.uid, nonCampUids, { allowSub: true });
                    for (const uid of placedRes.placed) addReward(uid);
                    if (placedRes.unplaced.length > 0) {
                        if (this.world) {
                            const names = placedRes.unplaced.map((uid) => this.inv.items.get(uid)?.def.name ?? String(uid)).join('、');
                            throw Error(`遭遇奖励 ${names} 地面容量不足，已完整回滚`);
                        }
                        for (const uid of placedRes.unplaced) {
                            this.inv.markUnplaced(uid);
                            const name = this.inv.items.get(uid)?.def.name ?? '';
                            this.noteWorldUnsupported(`遭遇奖励 ${name}(uid=${uid}) 地面容量不足，已保留在未放置列表`);
                            this.message(`地面没有足够空间放置 ${name}。`, 0xffc600);
                        }
                    }
                }
                for (const [id, count] of byId) rewards.push({ id, count });
            }
        }

        // DM.ApplyEncounter: RevealHex for every aMinimapHexes entry
        // ("xXy=label=flag"). Tracked on the engine so the world map applies it.
        for (const mh of encounter.minimapHexes) {
            const key = `${mh.x},${mh.y}`;
            this.revealedHexes.add(key);
            if (mh.label !== '') this.mapLabels.set(key, mh.label);
            else this.mapLabels.delete(key);
        }

        this.visits.push({
            eventId: id,
            name: encounter.name,
            type: encounter.type,
            conditionsAdded,
            conditionsRemoved,
            teleport,
            price: encounter.price,
            removedItems,
            failedRemovals,
            rewards,
        });
    }

    // Encounter.HandleResponse default branch: highest-complexity validated
    // response; ties are resolved by chance in declaration order.
    resolveResponse(selectedItems: { id: string; desc?: string; uid?: number; key?: string }[]): ResponseRule | null {
        const encounter = this.currentEncounter();
        if (!encounter) return null;
        const res = resolveNormalResponseRule(
            this.data, encounter.responses, this.selectedRefs(selectedItems),
            this.responseRuleCtx(this.activeConditions()), () => Math.random(),
        );
        return res.rule;
    }

    responsePreview(selectedItems: { id: string; desc?: string; uid?: number; key?: string }[]): { targetId: number; targetName: string; ruleRaw: string; complexity: number } {
        const rule = this.resolveResponse(selectedItems);
        const targetId = rule ? rule.output : 1;
        return {
            targetId,
            targetName: this.data.encounterName(targetId),
            ruleRaw: rule?.raw ?? '',
            complexity: rule?.complexity ?? 0,
        };
    }

    confirm(selectedItems: { id: string; desc: string; uid?: number; key?: string }[]): { transition: EncounterTransition; leftFacility: boolean; nextEvent: number } {
        const encounter = this.currentEncounter();
        const rule = this.resolveResponse(selectedItems);
        const targetId = rule ? rule.output : 1;
        const targetName = this.data.encounterName(targetId);
        const fromEvent = this.currentEvent;
        const fromName = encounter?.name ?? '';
        const trans: EncounterTransition = {
            fromEvent,
            fromName,
            responseItems: selectedItems.map((item) => ({ id: item.id, desc: item.desc })),
            ruleRaw: rule?.raw ?? '',
            targetId,
            targetName,
            leftFacility: targetId === 1,
        };
        this.transitions.push(trans);
        if (targetId === 1) {
            // DM.AppendEncounter ignores the null encounter (id 1); NextEncounter
            // then applies the blank encounter and returns to map/GAMEREADY.
            this.leftFacility = true;
            this.currentEvent = 1;
            return { transition: trans, leftFacility: true, nextEvent: 1 };
        }
        const selectedForRemoval = selectedItems
            .filter((item) => item.id.includes('.'))
            .map((item) => ({ id: item.id, count: 1, uid: item.uid, key: item.key }));
        this.enterEncounter(targetId, { selectedForRemoval });
        return { transition: trans, leftFacility: this.leftFacility, nextEvent: targetId };
    }

    // Read-only support check for a world-map story encounter (DM.EncounterCheck
    // -> NextEncounter -> GUIInventory.ApplyEncounter subset).
    encounterKind(id: number): 'missing' | 'story' | 'scavenge' | 'combat' | 'other' {
        const enc = this.data.encounters.get(id);
        if (!enc) return 'missing';
        return enc.type === 0 ? 'story' : enc.type === 1 ? 'scavenge' : enc.type === 2 ? 'combat' : 'other';
    }

    encounterQueueKind(id: number): 'story' | 'scavenge' | 'combat' | 'ai-exclusive' | 'unsupported' {
        const enc = this.data.encounters.get(id);
        if (!enc) return 'unsupported';
        if (enc.type === 1) return 'scavenge';
        if (enc.type === 2) return 'combat';
        if (enc.type !== 0) return 'unsupported';
        if (isAIExclusiveEncounter(this.data, id)) return 'ai-exclusive';
        return this.worldEncounterIssue(id) == null ? 'story' : 'unsupported';
    }

    worldEncounterIssue(id: number): string | null {
        const aiExclusive = isAIExclusiveEncounter(this.data, id);
        if (!SUPPORTED_WORLD_ENCOUNTER_IDS.has(id) && !aiExclusive) return `世界遭遇 #${id} 尚未移植`;
        const enc = this.data.encounters.get(id);
        if (!enc) return `遭遇 #${id} 不存在`;
        if (enc.type !== 0) return `遭遇 #${id} 类型 ${enc.type} 非普通事件，尚未移植`;
        if (enc.teleport.x !== 0 || enc.teleport.y !== 0) return `遭遇 #${id} 传送尚未支持`;
        if (enc.price > this.money) return `遭遇 #${id} 价格 ${enc.price} 超出当前金钱`;
        for (const value of enc.conditionsRaw) {
            if (value > 1 || value < -1) {
                const cid = Math.abs(value);
                if (!this.data.conditions.has(cid)) return `遭遇 #${id} 条件 ${cid} 未定义`;
                const support = isCreatureConditionFullySupported(this.data, cid, { includeNext: true });
                if (!support.ok) return `遭遇 #${id} 条件 ${cid} 未支持: ${support.detail ?? ''}`;
            }
        }
        if (enc.responses.length === 0) return `遭遇 #${id} 没有响应规则`;
        const targetSupported = (targetId: number) => targetId === 1 ||
            SUPPORTED_WORLD_ENCOUNTER_IDS.has(targetId) || isAIExclusiveEncounter(this.data, targetId);
        for (const rule of enc.responses) {
            for (const req of rule.requirements) {
                if (req.id === '') continue;
                if (req.isItem) {
                    if (!this.data.items.has(req.id)) return `遭遇 #${id} 响应物品 ${req.id} 未定义`;
                } else {
                    const ingId = Number(req.id);
                    if (!Number.isInteger(ingId) || !this.data.ingredients.has(ingId))
                        return `遭遇 #${id} 响应材料 ${req.id} 未定义`;
                }
            }
            const target = this.data.encounters.get(rule.output);
            if (!target) return `遭遇 #${id} 响应目标 #${rule.output} 不存在`;
            if (rule.output !== 1 && !targetSupported(rule.output)) {
                return `遭遇 #${id} 响应目标 #${rule.output} 尚未移植`;
            }
        }
        return null;
    }

    private captureWorldEncounterState() {
        return {
            medical: this.captureMedicalState(),
            currentEvent: this.currentEvent,
            visited: [...this.visited],
            visits: JSON.parse(JSON.stringify(this.visits)) as EventVisit[],
            transitions: JSON.parse(JSON.stringify(this.transitions)) as EncounterTransition[],
            leftFacility: this.leftFacility,
            responsePool: [...this.responsePool],
            availableOptions: [...this.availableOptions],
            messages: this.messages.map((m) => ({ ...m })),
        };
    }

    private restoreWorldEncounterState(snap: ReturnType<EncounterEngine['captureWorldEncounterState']>): void {
        this.restoreMedicalState(snap.medical);
        this.currentEvent = snap.currentEvent;
        this.visited.splice(0, this.visited.length, ...snap.visited);
        this.visits.splice(0, this.visits.length, ...snap.visits);
        this.transitions.splice(0, this.transitions.length, ...snap.transitions);
        this.leftFacility = snap.leftFacility;
        this.responsePool = [...snap.responsePool];
        this.availableOptions = [...snap.availableOptions];
        this.messages.splice(0, this.messages.length, ...snap.messages.map((m) => ({ ...m })));
    }

    // DM.NextEncounter -> ApplyEncounter for a supported world story encounter.
    beginWorldEncounter(id: number, options: { fault?: 'apply-throw' | 'validate-fail' } = {}): { ok: boolean; reason?: string } {
        const issue = this.worldEncounterIssue(id);
        if (issue) return { ok: false, reason: issue };
        const worldSnap = this.world ? this.world.captureCombatWorldSnapshot() : null;
        const engineSnap = this.captureWorldEncounterState();
        try {
            this.enterEncounter(id);
            if (this.currentEvent !== id) throw Error(`遭遇 #${id} 未能进入`);
            if (options.fault === 'apply-throw') throw Error('世界遭遇 apply 异常（故障注入）');
            if (options.fault === 'validate-fail') throw Error('世界遭遇校验失败（故障注入）');
            return { ok: true };
        } catch (error) {
            if (worldSnap && this.world) this.world.restoreCombatWorldSnapshot(worldSnap);
            this.restoreWorldEncounterState(engineSnap);
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
    }

    // Encounter.HandleResponse + ApplyEncounter for a world story encounter with
    // full snapshot rollback on unsupported targets or exceptions.
    confirmWorldEncounter(selectedItems: { id: string; desc: string; uid?: number; key?: string }[], options: { fault?: 'apply-throw' | 'validate-fail' } = {}): {
        ok: boolean; reason?: string; transition?: EncounterTransition; leftFacility?: boolean; nextEvent?: number;
    } {
        const worldSnap = this.world ? this.world.captureCombatWorldSnapshot() : null;
        const engineSnap = this.captureWorldEncounterState();
        try {
            const result = this.confirm(selectedItems);
            if (result.nextEvent !== 1) {
                const issue = this.worldEncounterIssue(result.nextEvent);
                if (issue) throw Error(issue);
            }
            if (options.fault === 'apply-throw') throw Error('世界遭遇响应 apply 异常（故障注入）');
            if (options.fault === 'validate-fail') throw Error('世界遭遇响应校验失败（故障注入）');
            return { ok: true, ...result };
        } catch (error) {
            if (worldSnap && this.world) this.world.restoreCombatWorldSnapshot(worldSnap);
            this.restoreWorldEncounterState(engineSnap);
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
    }

    stateItems(list: OwnedItem[]): StateItem[] {
        return list.map((item) => {
            const def = this.data.items.get(item.id);
            return {
                id: item.id,
                count: item.count,
                name: def?.name ?? item.id,
                desc: def?.desc ?? '',
            };
        });
    }

    stateItemsFromInstances(list: ItemInstance[]): StateItem[] {
        return list.map((inst) => ({
            id: inst.defId,
            count: 1,
            name: inst.def.name,
            desc: inst.def.desc,
            uid: inst.uid,
        }));
    }

    // Player.set AddRecipe (Player.as:305-331): hiddenID redirects to hidden recipe,
    // duplicate ignored, list sorted by m_strName (code-unit order as sortOn default).
    learnRecipe(id: number, visited: Set<number> = new Set()): void {
        const r = this.data.recipes.get(id);
        if (!r || visited.has(id)) return;
        visited.add(id);
        if (r.hiddenId > 0) {
            this.learnRecipe(r.hiddenId, visited);
            return;
        }
        if (!this.knownRecipeIds.includes(r.id)) {
            this.knownRecipeIds.push(r.id);
            this.knownRecipeIds.sort((a, b) => {
                const na = this.data.recipes.get(a)?.name ?? '';
                const nb = this.data.recipes.get(b)?.name ?? '';
                return na < nb ? -1 : na > nb ? 1 : 0;
            });
        }
    }

    private checkCarriedRecipeHints(): void {
        // ItemRecipeHint.UpdatePossessConditions: hint in a player-carried slot (or
        // inside a container in a carried slot) teaches its m_objRecipe.
        for (const item of this.inv.playerItemsRecursive()) {
            if (item.def.group !== 9) continue;
            if (item.hintRecipeId != null) this.learnRecipe(item.hintRecipeId);
        }
    }

    getCraftSession(): CraftSession {
        if (!this.craftSession) this.craftSession = new CraftSession(this.createCraftHost());
        return this.craftSession;
    }

    private createCraftHost(): CraftHost {
        return {
            data: this.data,
            inv: this.inv,
            isAlive: () => this.alive,
            hasCondition: (id) => (this.conditions.get(id) ?? 0) > 0,
            movesLeft: () => (this.world ? this.world.movesLeft : 0),
            setMovesLeft: (v) => { if (this.world) this.world.movesLeft = v; },
            hexKey: () => (this.world ? `${this.world.currentHex.col},${this.world.currentHex.row}` : this.hexKey()),
            isBattleOnHex: () => !!(this.world && (this.world.battle || this.world.battleEntry)),
            isBarterHex: () => ((this.world?.currentHex.barterTile ?? 0) !== 0),
            environmentBlock: () => {
                if (this.world && this.world.blocked) {
                    return `当前有未结算的世界遭遇「${this.world.blocked.name}」，已暂停制造.`;
                }
                return null;
            },
            skillIds: () => [...this.skills],
            campPoolItems: () => {
                const camp = this.campService.getCamp();
                const out: ItemInstance[] = [];
                const visit = (u: number) => {
                    const it = this.inv.items.get(u);
                    if (!it) return;
                    out.push(it);
                    for (const cu of it.contents) visit(cu);
                };
                for (const cu of camp.contents) visit(cu);
                return out;
            },
            knownRecipeIds: () => [...this.knownRecipeIds],
            learnRecipe: (id) => this.learnRecipe(id),
            sunlightAvailable: () => {
                if (!this.world) return false;
                const wx = this.world.weather;
                const notOvercast = wx ? !wx.bOvercast : false;
                const tod = this.world.timeOfDay;
                return notOvercast && tod > 0 && tod < 3;
            },
            onStatusChanged: () => { if (this.world) this.world.updateStatus(); },
            message: (text, color) => this.message(text, color ?? 0xffffff),
            noteUnsupported: (text) => { if (this.world) this.noteWorldUnsupported(text); this.noteUnsupported(text); },
            captureState: () => this.captureMedicalState(),
            restoreState: (snap) => this.restoreMedicalState(snap),
        };
    }

    summary(): Record<string, unknown> {
        const active = this.conditionsSatisfied(this.currentEncounter() ?? undefined);
        const conditionList = [...this.conditions.entries()]
            .filter(([, count]) => count > 0)
            .sort(([a], [b]) => a - b)
            .map(([id, count]) => ({
                id,
                count,
                name: this.data.conditions.get(id)?.name ?? '',
                desc: this.data.conditions.get(id)?.desc ?? '',
            }));
        return {
            skills: [...this.skills],
            traits: [...this.traits],
            conditions: conditionList,
            activeConditionIds: [...this.activeConditions()].sort((a, b) => a - b),
            baseConditionIds: [...this.data.baseConditions],
            inventory: this.stateItemsFromInstances(
                this.inv
                    .playerItemsRecursive()
                    .slice()
                    .sort((a, b) => a.uid - b.uid),
            ) as unknown as StateItem[],
            ground: this.stateItems(this.ground),
            itemInstances: this.inv.snapshot().items,
            slots: this.inv.snapshot().slots,
            groundContainers: this.inv.snapshot().ground,
            wounds: this.wounds.snapshot(),
            vitals: { ...this.vitals },
            vitalsBase: { ...this.vitalsBase },
            alive: this.alive,
            deathReason: this.deathReason,
            startDate: { ...this.startDate },
            gameStats: this.gameStats ? JSON.parse(JSON.stringify(this.gameStats)) : null,
            gameOver: this.gameOver ? JSON.parse(JSON.stringify(this.gameOver)) : null,
            immunities: [...this.immunities].sort((a, b) => a - b),
            conditionTimers: [...this.conditionStartMs.entries()].map(([id, start]) => {
                const d = this.data.conditions.get(id);
                return { id, remainingHours: d ? d.duration - (this.gameNowMs() - start) / 3600000 : 0, duration: d?.duration ?? 0 };
            }).filter((t) => t.duration > 0),
            lastInventoryFailure: this.inv.lastFailure ? { ...this.inv.lastFailure } : null,
            unplacedItems: [...this.inv.unplaced],
            healPerHour: (() => {
                const st = computePlayerStats(this.data, this.conditions).stats;
                return st.m_fHealPerHour + st.m_fHealPerHourMod;
            })(),
            money: this.money,
            knownRecipes: this.knownRecipeIds.map((id) => ({ id, name: this.data.recipes.get(id)?.name ?? '' })),
            craft: this.craftSession ? this.craftSession.snapshot() : null,
            morale: this.morale,
            hex: { ...this.hex },
            date: { ...this.date },
            currentEvent: this.currentEvent,
            currentEventName: this.data.encounterName(this.currentEvent),
            visited: [...this.visited],
            visits: this.visits.map((visit) => ({
                ...visit,
                conditionsAddedNames: visit.conditionsAdded.map((id) => ({
                    id,
                    name: this.data.conditions.get(id)?.name ?? '',
                })),
                conditionsRemovedNames: visit.conditionsRemoved.map((id) => ({
                    id,
                    name: this.data.conditions.get(id)?.name ?? '',
                })),
                rewardsNamed: visit.rewards.map((item) => ({
                    ...item,
                    name: this.data.items.get(item.id)?.name ?? item.id,
                })),
            })),
            transitions: [...this.transitions],
            leftFacility: this.leftFacility,
            unsupported: [...this.unsupported],
            currentConditionsSatisfied: active,
            limitations: [
                '伤口模型与基础医疗：17 部位切割/擦伤/感染/流血/疼痛/阈值、逐回合愈合，以及绷带/脏布/夹板装备到伤口槽、清洗消毒使用、止痛药/抗生素/纳米箱(211槽)、条件时效与后续转换、伤口装备磨损；复杂手术/战斗治疗/死亡EndGame画面未实现',
                '物品为独立 ItemInstance(uid)：容量/拖放/穿卸/自动拿起、条件性使用与基础制作/逆向制作已实现；bDegrade=1 充能使用放电、反向充能、手动堆叠合并/旋转与交易未实现（使用/制作路径预检拒绝）',
                '世界地图已实现地形随机化/视野/移动/行动点/回合/天气温度、地块初始地面宝物与搜寻点刷新、搜寻事件与掉落/事故结算；随机剧情/战斗世界遭遇、AI生物与跨日补货仍未实现',
                '制作限制：可用材料池不含营地栏（营地系统未移植），地面空间检查仅查地面容器；bTransferComponents 回退到已消耗代理的原版空引用分支与无部件记录物品的组件转移已安全阻止；FlxSave 已知配方持久化未实现。非搜寻遭遇的 ingredient 响应规则仍未实现',
                '非搜寻遭遇中含合成材料(ingredient)的响应规则未实现，会记录到 unsupported',
                '冷冻机构链内不变更日期；离开机构后由世界地图 EndPlayerTurn 推进时间',
            ],
        };
    }

    get dhRef(): DataHandler {
        return this.dh;
    }
}
