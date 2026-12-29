import type { DataHandler } from './data-handler';
import {
    buildGameData,
    generateTreasure,
    initialConditionIds,
    preconditionsOk,
    validateResponseItems,
    type EncounterRow,
    type GameData,
    type ItemDef,
    type OwnedItem,
    type ResponseRule,
} from './game-data';
import type { SkillSelection } from './new-game';
import { WorldSession, type MoveResult } from './world-session';
import { computePlayerStats, hexDistance, type WorldHost, type WorldMessage } from './world-core';
import { InventorySystem, type ItemInstance, type InventoryHost } from './inventory';
import { WoundSystem } from './wounds';
import { generateTreasureLoot, applyToolWearAndDischarge } from './loot';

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
    readonly conditions = new Map<number, number>();
    readonly inv: InventorySystem;
    readonly wounds: WoundSystem;
    readonly vitals = { blood: 1, immune: 1, pain: 1, coreTemp: 98.6, foodDebt: 0, waterDebt: 0, sleepDebt: 0 };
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
        };
        this.inv = new InventorySystem((id) => this.data.items.get(id), invHost);
        this.wounds = new WoundSystem({
            addCondition: (id) => this.addCondition(id),
            removeCondition: (id) => this.removeCondition(id),
            hasCondition: (id) => (this.conditions.get(id) ?? 0) > 0,
            getConditionDesc: (id) => this.data.conditions.get(id)?.desc ?? '',
            getConditionColorIndex: (id) => this.data.conditions.get(id)?.colorIndex ?? 0,
            getConditionFields: (id) => {
                const d = this.data.conditions.get(id);
                return d ? { fieldNames: d.fieldNames, modifiers: d.modifiers } : undefined;
            },
            isConditionFatal: (id) => this.data.conditions.get(id)?.fatal ?? false,
            getHealPerHour: () => {
                const st = computePlayerStats(this.data, this.conditions).stats;
                return st.m_fHealPerHour + st.m_fHealPerHourMod;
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
        // Creature 23 base conditions + selected skill/flaw aPossessConditions.
        const { added, removed } = initialConditionIds(this.data, this.skills, this.traits);
        for (const id of added) this.addCondition(id);
        for (const id of removed) this.removeCondition(id);
        // DM.StartGame: AddItemToSlot for 78.4 (slot 11), 88.0 (slot 23),
        // 89.0 (slot 5). Each unit is an independent ItemInstance; socketing
        // applies aEquipConditions matching the slot (19, 136, 681) through
        // InventorySystem so equip/unequip later stays symmetric.
        for (const [id, slot] of [['78.4', 11], ['88.0', 23], ['89.0', 5]] as const) {
            const created = this.inv.createInstance(id, 1);
            if (created.length > 0) this.inv.moveToSlot(created[0].uid, slot);
        }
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
        return (
            c.hour >= minH && c.hour <= maxH &&
            c.day >= minD && c.day <= maxD &&
            jsMonth >= minM && jsMonth <= maxM &&
            c.year >= minY && c.year <= maxY
        );
    }

    addCondition(id: number): void {
        if (id <= 0) return;
        const next = (this.conditions.get(id) ?? 0) + 1;
        this.conditions.set(id, next);
        const def = this.data.conditions.get(id);
        // PlayerCondition.ApplyEffects runs when stacked reaches 1 or condition is stackable.
        if (def && (next === 1 || def.stackable)) this.wounds?.applyConditionFieldEffects(id, 1);
        if (this.world) this.world.onExternalConditionsChanged();
    }

    removeCondition(id: number): void {
        const current = this.conditions.get(id) ?? 0;
        if (current <= 1) this.conditions.delete(id);
        else this.conditions.set(id, current - 1);
        const def = this.data.conditions.get(id);
        const remaining = this.conditions.get(id) ?? 0;
        if (def && (remaining === 0 || def.stackable)) this.wounds?.applyConditionFieldEffects(id, -1);
        if (this.world) this.world.onExternalConditionsChanged();
    }

    private onInventoryChanged(): void {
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

    moveItemToContainer(uid: number, containerUid: number, opts: { x?: number; y?: number; auto?: boolean } = {}) {
        return this.inv.moveToContainer(uid, containerUid, opts);
    }

    takeFromGroundAuto(uid: number) {
        return this.inv.takeFromGroundAuto(uid);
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

    debugEnterEncounterForTest(id: number, selectedForRemoval: { id: string; count: number; uid?: number }[]) {
        this.enterEncounter(id, { selectedForRemoval });
    }

    debugInventoryInvariants(): string[] {
        return this.inv.checkInvariants();
    }

    debugMoveItemToContainer(uid: number, containerUid: number, opts: { x?: number; y?: number; auto?: boolean } = {}) {
        return this.inv.moveToContainer(uid, containerUid, opts);
    }

    debugMoveItemToSlot(uid: number, slotIndex: number) {
        return this.inv.moveToSlot(uid, slotIndex);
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

    debugMoveItemToGround(uid: number, hexKey?: string) {
        return this.inv.dropToGround(uid, hexKey ?? this.hexKey());
    }

    message(text: string, color = 0xffffff): void {
        if (text === '') return;
        this.messages.push({ text, color, alpha: 1 });
        if (this.messages.length > 40) this.messages.shift();
    }

    noteWorldUnsupported(text: string): void {
        if (!this.unsupportedWorld.includes(text)) this.unsupportedWorld.push(text);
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
        // grpSkillSlot.SocketedItem().GetItems() -> selected skill items in insertion order.
        for (const id of this.skills) {
            const def = this.data.items.get(id);
            if (def) pool.push({ key: `skill:${id}`, id, def, source: 'skill' });
        }
        return pool;
    }

    private buildAvailableOptions(encounter: EncounterRow, pool: PoolEntry[], active: Set<number>): ResponseOption[] {
        const options: ResponseOption[] = [];
        const seen = new Set<string>();
        for (const rule of encounter.responses) {
            if (rule.hasIngredients) {
                this.noteUnsupported(`事件 ${encounter.id} 的响应 "${rule.raw}" 含合成材料(ingredient)要求，尚未实现`);
                continue;
            }
            const target = this.data.encounters.get(rule.output);
            if (!preconditionsOk(rule, target, active) || !this.conditionsSatisfied(target)) continue;
            const { ok, matched } = validateResponseItems(rule, pool);
            if (!ok) continue;
            for (const entry of matched) {
                if (seen.has(entry.key)) continue;
                seen.add(entry.key);
                options.push({
                    key: entry.key,
                    id: entry.id,
                    def: entry.def,
                    desc: this.data.encounterName(rule.output),
                    uid: entry.uid,
                });
            }
        }
        return options;
    }

    private enterEncounter(id: number, opts: { initial?: boolean; selectedForRemoval?: { id: string; count: number; uid?: number }[] } = {}): void {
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
        const removeList: { id: string; count: number; uid?: number }[] = generateTreasure(this.data, encounter.removeTreasureId);
        if (encounter.removeUsed && opts.selectedForRemoval) {
            for (const item of opts.selectedForRemoval) removeList.push({ id: item.id, count: item.count, uid: item.uid });
        }
        const groundKey = this.hexKey();
        const recordFailedRemoval = (id: string, count: number, reason: string, message: string) => {
            failedRemovals.push({ id, count, reason, message });
            this.noteUnsupported(`事件 ${id} 消耗物品失败(${reason}): ${message}`);
        };
        for (const item of removeList) {
            if (item.count <= 0 || !item.id.includes('.')) continue;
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
                const ground = this.inv.groundContainer(groundKey, true)!;
                const placedRes = this.inv.placeManyAuto(ground.uid, loot.allTopUids, { allowSub: true });
                const byId = new Map<string, number>();
                for (const uid of placedRes.placed) {
                    const defId = this.inv.items.get(uid)?.defId;
                    if (defId) byId.set(defId, (byId.get(defId) ?? 0) + 1);
                }
                for (const [id, count] of byId) rewards.push({ id, count });
                for (const uid of placedRes.unplaced) {
                    this.inv.markUnplaced(uid);
                    const name = this.inv.items.get(uid)?.def.name ?? '';
                    this.noteWorldUnsupported(`遭遇奖励 ${name}(uid=${uid}) 地面容量不足，已保留在未放置列表`);
                    this.message(`地面没有足够空间放置 ${name}。`, 0xffc600);
                }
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
    resolveResponse(selectedItems: { id: string }[]): ResponseRule | null {
        const encounter = this.currentEncounter();
        if (!encounter) return null;
        const valid: ResponseRule[] = [];
        for (const rule of encounter.responses) {
            if (rule.hasIngredients) continue;
            const target = this.data.encounters.get(rule.output);
            if (!preconditionsOk(rule, target, this.activeConditions()) || !this.conditionsSatisfied(target)) continue;
            if (validateResponseItems(rule, selectedItems).ok) valid.push(rule);
        }
        if (valid.length === 0) return null;
        let maxComplexity = -1;
        for (const rule of valid) maxComplexity = Math.max(maxComplexity, rule.complexity);
        const candidates = valid.filter((rule) => rule.complexity === maxComplexity);
        let accumulated = 0;
        for (const rule of candidates) {
            if (Math.random() < accumulated + rule.chance) return rule;
            accumulated += rule.chance;
        }
        // Source leaves _loc5_ = 1 (null encounter) when no chance roll succeeds.
        return null;
    }

    responsePreview(selectedItems: { id: string }[]): { targetId: number; targetName: string; ruleRaw: string; complexity: number } {
        const rule = this.resolveResponse(selectedItems);
        const targetId = rule ? rule.output : 1;
        return {
            targetId,
            targetName: this.data.encounterName(targetId),
            ruleRaw: rule?.raw ?? '',
            complexity: rule?.complexity ?? 0,
        };
    }

    confirm(selectedItems: { id: string; desc: string; uid?: number }[]): { transition: EncounterTransition; leftFacility: boolean; nextEvent: number } {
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
            .map((item) => ({ id: item.id, count: 1, uid: item.uid }));
        this.enterEncounter(targetId, { selectedForRemoval });
        return { transition: trans, leftFacility: this.leftFacility, nextEvent: targetId };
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
            lastInventoryFailure: this.inv.lastFailure ? { ...this.inv.lastFailure } : null,
            unplacedItems: [...this.inv.unplaced],
            healPerHour: (() => {
                const st = computePlayerStats(this.data, this.conditions).stats;
                return st.m_fHealPerHour + st.m_fHealPerHourMod;
            })(),
            money: this.money,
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
                '伤口模型已实现 GUIInventoryWound 的切割/擦伤/感染/流血/疼痛与逐回合愈合、失血/免疫/耐痛与条件阈值；包扎/夹板/治疗物品/手术/死亡结算未实现',
                '物品已改为独立 ItemInstance(uid)：地面/装备槽/容器容量与拖放/穿卸/自动拿起已实现；物品耐久与时间降解、充能、堆叠合并、右键使用/丢弃菜单、制作与交易未实现',
                '世界地图已实现地形随机化/视野/移动/行动点/回合/天气温度、地块初始地面宝物与搜寻点刷新、搜寻事件与掉落/事故结算；随机剧情/战斗世界遭遇、AI生物与跨日补货仍未实现',
                '含合成材料(ingredient)的响应规则未实现，会记录到 unsupported',
                '冷冻机构链内不变更日期；离开机构后由世界地图 EndPlayerTurn 推进时间',
            ],
        };
    }

    get dhRef(): DataHandler {
        return this.dh;
    }
}
