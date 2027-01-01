import type { GameData } from './game-data';
import type { InventorySystem, ItemInstance } from './inventory';
import { generateTreasureLoot } from './loot';

export type CampHexRef = {
    index: number; // FlxHexTile.nMapIndex
    col: number;
    row: number;
    defaultCampId: number;
    campItemsMax: number; // hextypes.nCampItems
};

export type CampHost = {
    currentHex(): CampHexRef;
    addCondition(id: number, rng?: () => number): void;
    removeCondition(id: number, rng?: () => number): void;
    hasCondition(id: number): boolean;
    message(text: string, color?: number): void;
    noteUnsupported(text: string): void;
    onCampChanged(): void;
};

export type CampBarSpec = {
    key: string;
    guiKey: string;
    label: string;
    value: number;
    visible: boolean;
};

// Creature / FlxHexTile / GUIInventory camp model (ItemCamp itself is an ItemInstance
// with .camp metadata; slot 208 = grpCampSlot, slot 209's 93.5 = grpAvailCampSlot box).
export class CampService {
    constructor(
        private readonly data: GameData,
        private readonly inv: InventorySystem,
        private readonly host: CampHost,
    ) {}

    private current(): CampHexRef {
        return this.host.currentHex();
    }

    private hexKey(hex: CampHexRef): string {
        return `${hex.col},${hex.row}`;
    }

    // FlxHexTile.GetCampObject lazy default-table creation + random sort.
    ensureTileCamps(hex: CampHexRef = this.current(), rng: () => number = Math.random): number[] {
        let list = this.inv.tileCamps.get(hex.index);
        if (!list) {
            const loot = generateTreasureLoot(this.data, this.inv, hex.defaultCampId, {
                roll: rng,
                onUnsupported: (m) => this.host.noteUnsupported(m),
            });
            list = loot.roots.filter((u) => this.inv.items.get(u)?.camp);
            // Non-camp roots in a default camp table (never in shipped tables): keep on ground.
            const extra = loot.allTopUids.filter((u) => !list!.includes(u));
            if (extra.length > 0) {
                const ground = this.inv.groundContainer(this.hexKey(hex), true);
                if (ground) this.inv.placeManyAuto(ground.uid, extra, { allowSub: true });
            }
            for (const uid of list) this.inv.campHomeHex.set(uid, hex.index);
            // FlxHexTile.Randomize comparator: Math.random() > 0.5 ? 1 : -1.
            list.sort(() => (rng() > 0.5 ? 1 : -1));
            this.inv.tileCamps.set(hex.index, list);
        }
        if (list.length === 0) {
            // GetCampObject lines 568-575: fallback treasure 517 when list empty (no re-sort).
            const fallback = generateTreasureLoot(this.data, this.inv, 517, {
                roll: rng,
                onUnsupported: (m) => this.host.noteUnsupported(m),
            });
            for (const uid of fallback.roots) {
                if (!this.inv.items.get(uid)?.camp) continue;
                list.push(uid);
                this.inv.campHomeHex.set(uid, hex.index);
            }
            if (list.length === 0) this.inv.tileCamps.set(hex.index, list);
        }
        return list;
    }

    campCountOnHex(hexIndex: number): number {
        return this.inv.tileCamps.get(hexIndex)?.length ?? 0;
    }

    tileCampUids(hexIndex: number = this.current().index): number[] {
        return [...(this.inv.tileCamps.get(hexIndex) ?? [])];
    }

    // FlxHexTile.GetCampObject(param1)
    getCampObject(hex: CampHexRef = this.current(), param1 = -1, rng: () => number = Math.random): ItemInstance {
        const list = this.ensureTileCamps(hex, rng);
        const idx = param1 === -1 || list.length <= param1 || param1 < 0 ? list.length - 1 : param1;
        const item = this.inv.items.get(list[idx]);
        if (item) return item;
        throw new Error(`GetCampObject(${param1}) failed for hex ${hex.index}: camp instances missing`);
    }

    // Creature.GetCamp(param1)
    getCamp(hex: CampHexRef = this.current(), rng: () => number = Math.random): ItemInstance {
        const in208 = this.inv.topItemInSlot(208);
        const tileList = this.inv.tileCamps.get(hex.index);
        if (in208 && tileList?.includes(in208.uid)) return in208;
        const known = this.inv.campKnownIndices.get(hex.index);
        if (!known || known.length === 0) return this.getCampObject(hex, -1, rng);
        return this.getCampObject(hex, known[known.length - 1], rng);
    }

    // Creature.GetCampList(param1)
    getCampList(hex: CampHexRef = this.current(), rng: () => number = Math.random): ItemInstance[] {
        if (!this.inv.tileCamps.has(hex.index)) this.getCampObject(hex, -1, rng);
        let known = this.inv.campKnownIndices.get(hex.index);
        const list = this.inv.tileCamps.get(hex.index) ?? [];
        if (!known) {
            known = list.map((_, i) => i);
            this.inv.campKnownIndices.set(hex.index, known);
            return list.map((u) => this.inv.items.get(u)!).filter(Boolean);
        }
        const out: ItemInstance[] = [];
        for (const idx of known) {
            const item = this.getCampObject(hex, idx, rng);
            if (item) out.push(item);
        }
        return out;
    }

    // Creature.RememberCamp(tile, camp, remove)
    rememberCamp(hexIndex: number, campUid: number, remove = false): void {
        const list = this.inv.tileCamps.get(hexIndex) ?? [];
        const campIdx = list.indexOf(campUid);
        if (campIdx < 0) return;
        if (!this.inv.campKnownIndices.has(hexIndex)) {
            this.inv.campKnownIndices.set(hexIndex, list.map((_, i) => i));
        }
        const known = this.inv.campKnownIndices.get(hexIndex)!;
        const pos = known.indexOf(campIdx);
        if (pos < 0) known.push(campIdx);
        else if (remove) known.splice(pos, 1);
    }

    // Creature.SetCamp(tile, camp)
    setCamp(hex: CampHexRef, campUid: number): void {
        const list = this.inv.tileCamps.get(hex.index) ?? [];
        const campIdx = list.indexOf(campUid);
        if (campIdx < 0) return;
        if (!this.inv.campKnownIndices.has(hex.index)) {
            this.inv.campKnownIndices.set(hex.index, list.map((_, i) => i));
        }
        const known = this.inv.campKnownIndices.get(hex.index)!;
        this.inv.campMarkers.add(this.current().index); // AS3 this.m_tilCurrentHex.IsCampTile = true
        const prev = known.indexOf(campIdx);
        known.push(campIdx);
        if (prev >= 0) known.splice(prev, 1);
    }

    // GUIInventory.UpdateCampItems (lines 3050-3084). Active camp lives in slot 208;
    // non-active remembered camps on this hex are placed in the 93.5 available list.
    updateCampItems(hex: CampHexRef = this.current(), rng: () => number = Math.random): void {
        const avail = this.inv.availCampContainer(true)!;
        for (const uid of [...avail.contents]) this.inv.releaseToLooseTileList(uid);

        const currentActive = this.inv.topItemInSlot(208);
        const target = this.getCamp(hex, rng);
        if (currentActive?.uid !== target.uid) {
            if (currentActive) this.inv.unsocketToLoose(currentActive.uid);
            if (!target.parentUid && target.slotIndex == null) {
                // target is loose on tile list; moveToSlot will detach + attach into 208.
            }
            const res = this.inv.moveToSlot(target.uid, 208);
            if (!res.ok) {
                this.host.message(`无法切换当前营地: ${res.message ?? ''}`, 0xffc600);
                this.host.noteUnsupported(`UpdateCampItems 无法将营地 ${target.defId}(uid=${target.uid}) 放入槽208: ${res.reason ?? ''}`);
                if (currentActive) this.inv.moveToSlot(currentActive.uid, 208);
            }
        }

        const camps = this.getCampList(hex, rng);
        for (const c of camps) {
            if (c.uid === target.uid) continue;
            if (c.parentUid === avail.uid) continue;
            const placed = this.inv.placeManyAuto(avail.uid, [c.uid], { allowSub: false });
            if (!placed.placed.includes(c.uid)) {
                this.inv.releaseToLooseTileList(c.uid);
            }
        }
        this.inv.syncPossessConditions();
        this.host.onCampChanged();
    }

    // GUIInventory.ContextTakeDrop for grpAvailCampSlot (lines 1423-1432).
    switchCampFromAvail(hex: CampHexRef = this.current(), campUid: number): { ok: boolean; reason?: string; message?: string } {
        const avail = this.inv.availCampContainer(false);
        const target = this.inv.items.get(campUid);
        if (!avail || !target || target.parentUid !== avail.uid || !target.camp) {
            const msg = '所选营地不在可用营地列表中。';
            this.host.message(msg, 0xffc600);
            return { ok: false, reason: 'not-in-avail-camp', message: msg };
        }
        const tileList = this.inv.tileCamps.get(hex.index) ?? [];
        if (!tileList.includes(campUid)) {
            const msg = '所选营地不属于当前地块。';
            this.host.message(msg, 0xffc600);
            return { ok: false, reason: 'wrong-hex', message: msg };
        }
        const old = this.inv.topItemInSlot(208);
        if (old) this.inv.unsocketToLoose(old.uid);
        const res = this.inv.moveToSlot(campUid, 208);
        if (!res.ok) {
            if (old) this.inv.moveToSlot(old.uid, 208);
            this.host.message(res.message ?? '营地切换失败。', 0xffc600);
            return { ok: false, reason: 'switch-failed', message: res.message };
        }
        this.setCamp(hex, campUid);
        if (old) {
            const back = this.inv.placeManyAuto(avail.uid, [old.uid], { allowSub: false });
            if (!back.placed.includes(old.uid)) this.inv.releaseToLooseTileList(old.uid);
        }
        this.inv.syncPossessConditions();
        this.host.onCampChanged();
        return { ok: true };
    }

    // ContextTakeDrop (GUIInventory.as:1276-1435) restricted to sources shown in camp panel.
    contextTakeDrop(hex: CampHexRef = this.current(), uid: number): { ok: boolean; message?: string; switched?: boolean } {
        const inst = this.inv.items.get(uid);
        if (!inst) return { ok: false, message: '物品不存在。' };
        const avail = this.inv.availCampContainer(false);
        if (avail && inst.parentUid === avail.uid) {
            const r = this.switchCampFromAvail(hex, uid);
            return { ok: r.ok, message: r.message, switched: r.ok };
        }
        const ground = this.inv.groundContainer(this.hexKey(hex), true)!;
        const effSlot = this.inv.effectivePlayerSlot(uid);
        let res;
        if (effSlot === 208) {
            // grpSlotSource == grpCampSlot && objParentItem != null -> grpGroundSlot (line 1419-1421).
            res = this.inv.moveToContainer(uid, ground.uid, { auto: true });
        } else if (effSlot === 200 && this.isDescendantOf(uid, ground.uid)) {
            // PANEL_CAMP ground source -> grpCampSlot (lines 1326-1328, AddItemToSlot).
            const camp = this.inv.topItemInSlot(208);
            if (!camp) {
                const msg = '当前没有已使用的营地容器。';
                this.host.message(msg, 0xffc600);
                return { ok: false, message: msg };
            }
            res = this.inv.moveToContainer(uid, camp.uid, { auto: true });
        } else {
            res = this.inv.moveToContainer(uid, ground.uid, { auto: true });
        }
        if (!res.ok) this.host.message(res.message ?? '移动失败。', 0xffc600);
        else this.host.onCampChanged();
        return { ok: res.ok, message: res.message };
    }

    private isDescendantOf(uid: number, ancestorUid: number): boolean {
        let cur = this.inv.items.get(uid)?.parentUid ?? null;
        let guard = 0;
        while (cur != null && guard++ < 64) {
            if (cur === ancestorUid) return true;
            cur = this.inv.items.get(cur)?.parentUid ?? null;
        }
        return false;
    }

    // GUIInventory.ContextEmpty (lines 1213-1271): contents go to ground; items that do
    // not fit return to the container (or managed unplaced if even that fails).
    emptyContainerContents(uid: number): { ok: boolean; reason?: string; message?: string; moved?: number; kept?: number } {
        const item = this.inv.items.get(uid);
        if (!item || item.contents.length === 0) {
            return { ok: false, reason: 'empty', message: '该容器没有可倒出的物品。' };
        }
        const ground = this.inv.groundContainer(this.hexKey(this.current()), true)!;
        let moved = 0;
        let kept = 0;
        for (const childUid of [...item.contents]) {
            const toGround = this.inv.moveToContainer(childUid, ground.uid, { auto: true });
            if (toGround.ok) {
                moved++;
                continue;
            }
            const back = this.inv.moveToContainer(childUid, item.uid, { auto: true });
            if (!back.ok) {
                this.inv.detachToUnplaced(childUid);
                this.host.noteUnsupported(`ContextEmpty: ${item.defId} 的内容物 ${childUid} 无法放回或落地面，已保留在未放置列表`);
            }
            kept++;
        }
        this.host.onCampChanged();
        return { ok: true, moved, kept };
    }

    // UpdateEncounterItems lines 3473-3478: found camp group 12 joins m_vCampItems when
    // below hex nCampItems, goes into grpAvailCampSlot and is remembered; else ground.
    tryPlaceFoundCamp(campUid: number, hex: CampHexRef = this.current(), rng: () => number = Math.random): boolean {
        const inst = this.inv.items.get(campUid);
        if (!inst || inst.def.group !== 12) return false;
        const existing = this.inv.tileCamps.get(hex.index);
        const count = existing ? existing.length : 0;
        if (count >= hex.campItemsMax) {
            // Camp format 6 cannot enter ground 93.4; keep overflow in managed unplaced list.
            this.inv.markUnplaced(campUid);
            this.host.onCampChanged();
            return false;
        }
        const list = existing ?? [];
        list.push(campUid);
        this.inv.tileCamps.set(hex.index, list);
        this.inv.campHomeHex.set(campUid, hex.index);
        this.rememberCamp(hex.index, campUid);
        const avail = this.inv.availCampContainer(true)!;
        if (inst.parentUid !== avail.uid) {
            const placed = this.inv.placeManyAuto(avail.uid, [campUid], { allowSub: false });
            if (!placed.placed.includes(campUid)) this.inv.releaseToLooseTileList(campUid);
        }
        void rng;
        this.host.onCampChanged();
        return true;
    }

    // GUIInventory.UpdateEncounterItems lines 3269-3293: ItemCamp in m_vRemoveTreasure.
    removeCampByDefId(defId: string, hex: CampHexRef = this.current(), rng: () => number = Math.random): boolean {
        const group = Number(defId.split('.')[0]);
        const sub = Number(defId.split('.')[1]);
        if (group !== 12 || !Number.isFinite(sub)) return false;
        let target: ItemInstance | null = null;
        const tileList = this.inv.tileCamps.get(hex.index) ?? [];
        const active = this.inv.topItemInSlot(208);
        if (active && active.defId === defId && tileList.includes(active.uid)) target = active;
        if (!target) {
            const avail = this.inv.availCampContainer(false);
            const inAvail = avail?.contents.find((u) =>
                tileList.includes(u) && this.inv.items.get(u)?.defId === defId);
            if (inAvail != null) target = this.inv.items.get(inAvail)!;
        }
        if (!target) {
            const found = tileList.find((u) => this.inv.items.get(u)?.defId === defId);
            if (found != null) target = this.inv.items.get(found)!;
        }
        if (!target) return false;

        // Preserve contents (and components) before removing camp instance so nothing is lost.
        const ground = this.inv.groundContainer(this.hexKey(hex), true)!;
        for (const childUid of [...target.contents]) {
            const r = this.inv.moveToContainer(childUid, ground.uid, { auto: true });
            if (!r.ok) this.inv.detachToUnplaced(childUid);
        }
        for (const compUid of [...target.components]) {
            this.inv.detachComponent(compUid);
            const r = this.inv.moveToContainer(compUid, ground.uid, { auto: true });
            if (!r.ok) this.inv.detachToUnplaced(compUid);
        }

        const idxInTile = (this.inv.tileCamps.get(hex.index) ?? []).indexOf(target.uid);
        if (idxInTile >= 0) this.rememberCamp(hex.index, target.uid, true);
        if (this.inv.tileCamps.has(hex.index)) {
            const arr = this.inv.tileCamps.get(hex.index)!;
            const i = arr.indexOf(target.uid);
            if (i >= 0) arr.splice(i, 1);
        }
        this.inv.campHomeHex.delete(target.uid);

        if (target.slotIndex != null) this.inv.unsocketToLoose(target.uid);
        else if (target.parentUid != null) this.inv.releaseToLooseTileList(target.uid);
        this.inv.consumeInstance(target.uid);

        // AS3 line 3289-3292: if m_vCampItems became empty, append default camp treasure (unsorted).
        const listAfter = this.inv.tileCamps.get(hex.index) ?? [];
        if (listAfter.length === 0) {
            const refill = generateTreasureLoot(this.data, this.inv, hex.defaultCampId, {
                roll: rng,
                onUnsupported: (m) => this.host.noteUnsupported(m),
            });
            for (const uid of refill.roots) {
                if (!this.inv.items.get(uid)?.camp) continue;
                listAfter.push(uid);
                this.inv.campHomeHex.set(uid, hex.index);
            }
            this.inv.tileCamps.set(hex.index, listAfter);
        }
        this.updateCampItems(hex, rng);
        this.host.onCampChanged();
        return true;
    }

    // Creature.DropItem overflow chain (lines 1970-1981): ground container first, then each m_vCampItems.
    dropItemOverflowChain(uid: number, hex: CampHexRef = this.current()): { ok: boolean; placedIn?: 'ground' | 'camp' | 'unplaced' } {
        const ground = this.inv.groundContainer(this.hexKey(hex), true)!;
        if (this.inv.moveToContainer(uid, ground.uid, { auto: true }).ok) {
            this.host.onCampChanged();
            return { ok: true, placedIn: 'ground' };
        }
        const list = this.inv.tileCamps.get(hex.index) ?? [];
        for (const campUid of list) {
            if (!this.inv.items.has(campUid)) continue;
            if (this.inv.moveToContainer(uid, campUid, { auto: true }).ok) {
                this.host.onCampChanged();
                return { ok: true, placedIn: 'camp' };
            }
        }
        this.inv.detachToUnplaced(uid);
        this.host.onCampChanged();
        return { ok: false, placedIn: 'unplaced' };
    }

    // GUIInventory.UpdateCampStats (lines 3086-3093) + PANEL_CAMP visibility (5066-5068).
    campBars(camp: ItemInstance | null = this.inv.topItemInSlot(208)): CampBarSpec[] {
        const c = camp?.camp;
        const s = c?.stats ?? { awareness: 0, visibility: 1, wetTempAdjust: 0, healPerHourMod: 0, sleepQuality: 0 };
        return [
            { key: 'concealment', guiKey: 'GUIInventory.grpCampConcealment', label: '隐蔽处:', value: 1 - s.visibility, visible: this.host.hasCondition(122) },
            { key: 'shelter', guiKey: 'GUIInventory.grpCampShelter', label: '庇护所:', value: -s.wetTempAdjust / 15, visible: true },
            { key: 'sleepQuality', guiKey: 'GUIInventory.grpCampSleepQuality', label: '睡眠:', value: 1 + s.sleepQuality, visible: true },
            { key: 'healRate', guiKey: 'GUIInventory.grpCampHealRate', label: '治疗:', value: 12 * s.healPerHourMod, visible: this.host.hasCondition(53) },
            { key: 'alertness', guiKey: 'GUIInventory.grpCampAlertness', label: '警戒:', value: s.awareness, visible: this.host.hasCondition(207) },
        ];
    }

    activeCampStats(): { subType: number; desc: string; stats: NonNullable<ItemInstance['camp']>['stats']; modifiers: number[]; uid: number } | null {
        const camp = this.inv.topItemInSlot(208);
        if (!camp?.camp) return null;
        return { uid: camp.uid, subType: camp.camp.subType, desc: camp.desc || camp.def.desc, stats: { ...camp.camp.stats }, modifiers: [...camp.camp.conditionModifiers] };
    }
}
