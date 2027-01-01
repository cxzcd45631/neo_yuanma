import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import type { WorldSession } from './world-session';
import type { EncounterRow, ItemDef, ResponseRule } from './game-data';
import {
    buildResponseOptions,
    computeScavengePreview,
    computeScavengeRollOutcome,
    resolveNormalResponseRule,
    targetPreconditionsOk,
    validatePlayerResponse,
    type ScavengePreviewResult,
    type ScavItemRef,
    type UsedToolCharge,
    type ScavengeRuleCtx,
} from './scavenge';
import {
    applyToolWearAndDischarge,
    chargeSupplyForInstance,
    descendantUids,
    generateTreasureLoot,
    rollTreasureIds,
} from './loot';

export type ActiveScavengeView = {
    row: EncounterRow;
    id: number;
    type: number;
    name: string;
    desc: string;
    image: string;
    treasureId: number;
    conditionsRaw: number[];
};

type ApplyJob = {
    preTreasureUnits: number[] | null; // all unit uids of pre-generated m_vTreasure
    preTreasureLeaderCount: number; // m_vTreasure.length before UpdateEncounterItems
    removeIds: string[] | null; // m_vRemoveTreasure unit IDs generated in HandleResponse
    removeSelectedUids: number[]; // selected proxies for bRemoveUsed
    usedCharges: UsedToolCharge[]; // m_dictUsedItems entries
};

type HistoryEntry = {
    eventId: number;
    name: string;
    desc: string;
    type: number;
    conditionsAdded: number[];
    conditionsRemoved: number[];
    rewards: { uid: number; id: string; name: string }[];
    placedRewardUids: number[];
    failedRemovals: { id: string; reason: string; message: string }[];
    dischargeToolUids: number[];
    outcomeSource: string;
    siteRemovedUid: number | null;
    apAfter: number;
};

export class ScavengeSession {
    open = false;
    currentRow!: EncounterRow;
    view!: ActiveScavengeView;
    availItems: ScavItemRef[] = [];
    selectedItems: ScavItemRef[] = [];
    poolRefs: ScavItemRef[] = [];
    exclusive = false;
    exclusiveTreasure = false;
    hasTreasureButton = false;
    scavLocUid: number | null = null; // GUIInventory.m_objScavLoc
    rewardClockMs: number; // DM.m_fLastReward mirror for world session
    nowMsOverride: number | null = null;
    readonly history: HistoryEntry[] = [];
    readonly unsupportedNotes: string[] = [];
    lastPreview: ScavengePreviewResult | null = null;
    private readonly rng: () => number;
    private readonly nowMs: () => number;

    constructor(
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly world: WorldSession,
        opts: { rng?: () => number; nowMs?: () => number } = {},
    ) {
        this.rng = opts.rng ?? (() => Math.random());
        this.nowMs = opts.nowMs ?? (() => performance.now());
        this.rewardClockMs = world.lastRewardMs;
    }

    private get data() {
        return this.engine.data;
    }

    private get inv() {
        return this.engine.inv;
    }

    private noteWorld(text: string): void {
        if (!this.engine.unsupportedWorld.includes(text)) this.engine.unsupportedWorld.push(text);
        this.unsupportedNotes.push(text);
    }

    private message(text: string, color = 0xffffff): void {
        this.world.emitMessageFromSession(text, color);
    }

    // StartGame DM.m_fLastReward semantics: nowMs clock shared with WorldSession.
    private now(): number {
        return this.nowMsOverride ?? this.nowMs();
    }

    private ruleCtx(): ScavengeRuleCtx {
        return {
            activeConditions: this.engine.activeConditions(),
            money: this.engine.money,
            hasCondition: (id) => (this.engine.conditions.get(id) ?? 0) > 0,
        };
    }

    private makeViewFromRow(row: EncounterRow, overrides: Partial<Pick<EncounterRow, 'name' | 'desc' | 'image' | 'conditionsRaw' | 'treasureId' | 'type'>> = {}): ActiveScavengeView {
        const merged: EncounterRow = { ...row, ...overrides, id: row.id };
        return {
            row: merged,
            id: merged.id,
            type: merged.type,
            name: merged.name,
            desc: merged.desc,
            image: merged.image,
            treasureId: merged.treasureId,
            conditionsRaw: merged.conditionsRaw,
        };
    }

    // PlayState.PlayerScavenge + DM.AppendEncounter + DM.NextEncounter.
    beginPlayerScavenge(): boolean {
        if (this.world.blocked) {
            this.message('存在未结算的世界遭遇，无法开始搜寻。', 0xff9c7a);
            return false;
        }
        const base = this.data.encounters.get(42);
        if (!base) {
            this.noteWorld('搜寻入口遭遇 42 不存在于 encounters.xml');
            return false;
        }
        this.scavLocUid = null;
        this.open = true;
        if (!this.world.scavTutorialSeen) {
            const tut = this.data.encounters.get(69);
            // Original clones encounter 42 and copies enc69's m_strImg and m_strDesc only.
            const view = this.makeViewFromRow(base, {
                image: tut ? tut.image : base.image,
                desc: tut ? tut.desc : base.desc,
            });
            this.world.scavTutorialSeen = true;
            this.world.lastRewardMs = this.rewardClockMs;
            this.applyEntry(view, { preTreasureUnits: null, preTreasureLeaderCount: 0, removeIds: null, removeSelectedUids: [], usedCharges: [] }, 'PlayerScavenge(首次教程图文)');
            if (!this.data.gameVars.has('__port_noted_scavtut')) {
                this.data.gameVars.set('__port_noted_scavtut', '1');
                this.noteWorld('搜寻教程标记 bScavTut 仅在本次运行内记录（FlxSave 偏好持久化未移植）');
            }
        } else {
            const view = this.makeViewFromRow(base);
            this.world.lastRewardMs = this.rewardClockMs;
            this.applyEntry(view, { preTreasureUnits: null, preTreasureLeaderCount: 0, removeIds: null, removeSelectedUids: [], usedCharges: [] }, 'PlayerScavenge');
        }
        return true;
    }

    // Direct test/scenario entry into an encounter within the scavenge session.
    enterRowForTest(id: number): boolean {
        const row = this.data.encounters.get(id);
        if (!row) return false;
        this.scavLocUid = null;
        this.open = true;
        this.applyEntry(this.makeViewFromRow(row), { preTreasureUnits: null, preTreasureLeaderCount: 0, removeIds: null, removeSelectedUids: [], usedCharges: [] }, 'enterRowForTest');
        return true;
    }

    private buildPool(row: EncounterRow): { pool: ScavItemRef[]; tokens: ScavItemRef[] } {
        const pool: ScavItemRef[] = [];
        // GUIInventory.UpdateEncounterItems line 3387: treasure(nItemsID) GenerateTreasure().
        const tokenIds = rollTreasureIds(this.data, this.inv, row.itemsId, {
            roll: this.rng,
            onUnsupported: (m) => this.noteWorld(m),
        });
        const tokens: ScavItemRef[] = [];
        tokenIds.forEach((id, index) => {
            const def = this.data.items.get(id);
            if (!def) {
                this.noteWorld(`搜寻事件 ${row.id} 的 nItemsID=${row.itemsId} 生成了未知物品 ${id}，已跳过该池条目`);
                return;
            }
            const ref: ScavItemRef = { key: `token:${index}:${id}`, id, def, isToken: true, supply: new Map() };
            tokens.push(ref);
            pool.push(ref);
        });
        for (const inst of this.inv.playerItemsRecursive()) {
            pool.push({ key: `inst:${inst.uid}`, id: inst.defId, def: inst.def, uid: inst.uid, supply: chargeSupplyForInstance(this.inv, inst.uid) });
        }
        const hexKey = this.world.currentHex.col + ',' + this.world.currentHex.row;
        for (const top of this.inv.groundInstances(hexKey)) {
            const all = [top.uid, ...descendantUids(this.inv, top.uid)];
            for (const uid of all) {
                if (pool.some((r) => r.key === 'inst:' + uid)) continue;
                const inst = this.inv.items.get(uid);
                if (!inst) continue;
                pool.push({ key: `inst:${uid}`, id: inst.defId, def: inst.def, uid, supply: chargeSupplyForInstance(this.inv, uid) });
            }
        }
        // sprPlayer.GetCamp().GetItems(): active camp contents recursively.
        const camp = this.engine.campService.getCamp(undefined, this.rng);
        const visitCamp = (uid: number) => {
            const inst = this.inv.items.get(uid);
            if (!inst) return;
            if (!pool.some((r) => r.key === 'inst:' + uid)) {
                pool.push({ key: `inst:${uid}`, id: inst.defId, def: inst.def, uid, supply: chargeSupplyForInstance(this.inv, uid) });
            }
            for (const child of inst.contents) visitCamp(child);
        };
        for (const uid of camp.contents) visitCamp(uid);
        // grpSkillSlot.SocketedItem().GetItems(): selected skills as item defs (91.x).
        for (const id of this.engine.skills) {
            const def = this.data.items.get(id);
            if (!def) continue;
            pool.push({ key: `skill:${id}`, id, def, isSkill: true, supply: new Map() });
        }
        return { pool, tokens };
    }

    // DM.ApplyEncounter + GUIInventory.UpdateEncounterItems relevant subset.
    private applyEntry(view: ActiveScavengeView, job: ApplyJob, source: string, siteRemovedUid: number | null = null): void {
        const row = view.row;
        const conditionsAdded: number[] = [];
        const conditionsRemoved: number[] = [];

        // DM.ApplyEncounter teleport/price/creature guard: reachable scavenge outcomes have none.
        const hasTeleport = row.teleport.x !== 0 || row.teleport.y !== 0 || (row as unknown as { teleportRange?: number }).teleportRange;
        void hasTeleport;
        const teleportRange = row.teleportRange ?? 0;
        if (row.teleport.x !== 0 || row.teleport.y !== 0 || teleportRange > 0 || (row.creatureId ?? 0) > 0 || row.type === 2) {
            this.noteWorld(`搜寻遭遇链目标 ${row.id} 含传送/刷怪/战斗分支，已安全阻止且不继续结算`);
            this.closeToMap('blocked-outcome');
            return;
        }
        if (row.price !== 0) this.engine.money -= row.price;

        for (const v of view.conditionsRaw) {
            if (v > 1) {
                // bPermanent conditions (like 99 with m_fMovesLeft=-1) apply field effects
                // once inside engine.addCondition without entering aCurrentStates.
                this.engine.addCondition(v);
                conditionsAdded.push(v);
            } else if (v < -1) {
                this.engine.removeCondition(-v);
                conditionsRemoved.push(-v);
            }
        }
        this.world.updateStatus();

        // UpdateEncounterItems: m_dictUsedItems discharge/degrade (skipped for items in remove list).
        const dischargeToolUids: number[] = [];
        const removeSet = new Set(job.removeSelectedUids);
        for (const entry of job.usedCharges) {
            if (entry.ref.uid == null || entry.ref.isToken || entry.ref.isSite) continue;
            if (removeSet.has(entry.ref.uid)) continue;
            if (!this.inv.items.has(entry.ref.uid)) continue;
            applyToolWearAndDischarge(
                this.data,
                this.inv,
                entry.ref.uid,
                { uses: entry.uses, hours: entry.hours, hexes: entry.hexes },
                this.world.currentHex.col + ',' + this.world.currentHex.row,
                this.engine.playerName,
                this.rng,
                (m) => this.noteWorld(m),
                (text, color) => this.message(text, color),
            );
            dischargeToolUids.push(entry.ref.uid);
        }

        // UpdateEncounterItems removal list (lines 3256-3331).
        const removeIds = job.removeIds && job.removeIds.length > 0
            ? [...job.removeIds]
            : rollTreasureIds(this.data, this.inv, row.removeTreasureId, { roll: this.rng, onUnsupported: (m) => this.noteWorld(m) });
        const failedRemovals: { id: string; reason: string; message: string }[] = [];
        const hexKey = this.world.currentHex.col + ',' + this.world.currentHex.row;
        const removeOneByDef = (id: string) => {
            const r1 = this.inv.removeByDefIdDetailed(id, { scope: 'player', count: 1 });
            if (r1.removed.length > 0) return true;
            if (r1.blocked) {
                failedRemovals.push({ id, reason: r1.blocked.reason, message: r1.blocked.message });
                this.noteWorld(`搜寻事件 ${row.id} 移除物品 ${id} 被拒绝: ${r1.blocked.message}`);
                return false;
            }
            const r2 = this.inv.removeByDefIdDetailed(id, { scope: 'ground', hexKey, count: 1 });
            if (r2.removed.length > 0) return true;
            if (r2.blocked) {
                failedRemovals.push({ id, reason: r2.blocked.reason, message: r2.blocked.message });
                this.noteWorld(`搜寻事件 ${row.id} 移除地面物品 ${id} 被拒绝: ${r2.blocked.message}`);
            }
            return false;
        };
        if (row.removeUsed) {
            for (const uid of job.removeSelectedUids) {
                const inst = this.inv.items.get(uid);
                if (!inst) {
                    failedRemovals.push({ id: String(uid), reason: 'missing-item', message: '指定移除物品不存在' });
                    continue;
                }
                const r = this.inv.removeByDefIdDetailed(inst.defId, { uid });
                if (r.removed.length === 0) {
                    const reason = r.blocked?.reason ?? 'consume-failed';
                    const msg = r.blocked?.message ?? '消耗失败';
                    failedRemovals.push({ id: inst.defId, reason, message: msg });
                    this.noteWorld(`搜寻事件 ${row.id} bRemoveUsed 消耗 uid=${uid} 失败: ${msg}`);
                }
            }
        }
        for (const id of removeIds) {
            if (!id.includes('.')) continue;
            if (id.startsWith('12.') && this.engine.campService.removeCampByDefId(id, undefined, this.rng)) continue;
            removeOneByDef(id);
        }

        // Build pool and response options before adding rewards to ground (line 3387 vs 3440).
        const { pool } = this.buildPool(row);
        this.poolRefs = pool;
        const ctx = this.ruleCtx();
        const options = buildResponseOptions(this.data, row.responses, pool, ctx);
        this.availItems = options.map((o) => ({ ...o.ref }));
        // GUIInventory option descriptions use target encounter names; UI keeps its own label mapping.

        // DM.ApplyEncounter special case id == 42: append hex m_vScavengeItems into avail slot.
        if (row.id === 42) {
            for (const inst of this.world.siteItems(hexKey)) {
                const ref: ScavItemRef = {
                    key: `inst:${inst.uid}`,
                    id: inst.defId,
                    def: inst.def,
                    uid: inst.uid,
                    isSite: true,
                    supply: chargeSupplyForInstance(this.inv, inst.uid),
                };
                if (!this.availItems.some((r) => r.key === ref.key)) this.availItems.push(ref);
            }
        }
        this.selectedItems = [];

        // Reward treasure placement (lines 3436-3485).
        const preCount = job.preTreasureLeaderCount;
        const treasurePlaced = row.id !== 1;
        const rewards: { uid: number; id: string; name: string }[] = [];
        const placedRewardUids: number[] = [];
        if (treasurePlaced) {
            let units = job.preTreasureUnits ?? [];
            if (preCount === 0 || job.preTreasureUnits == null) {
                const generated = generateTreasureLoot(this.data, this.inv, row.treasureId, {
                    param1: false,
                    roll: this.rng,
                    onUnsupported: (m) => this.noteWorld(m),
                });
                units = generated.allTopUids;
            }
            const ground = this.inv.groundContainer(hexKey, true);
            if (ground && units.length > 0) {
                // UpdateEncounterItems lines 3473-3482: group 12 camps go into camp list / avail camp slot,
                // other items into ground; camp overflow when nCampItems reached cannot enter ground format 6.
                const nonCampUnits: number[] = [];
                for (const u of units) {
                    const inst = this.inv.items.get(u);
                    if (!inst) continue;
                    if (inst.def.group === 12) {
                        if (this.engine.campService.tryPlaceFoundCamp(u, undefined, this.rng)) {
                            rewards.push({ uid: u, id: inst.defId, name: inst.def.name });
                            placedRewardUids.push(u);
                        } else {
                            this.inv.markUnplaced(u);
                            this.message(`营地数量已达上限，未能安置 ${inst.def.name}。`, 0xffc600);
                            this.noteWorld(`搜寻奖励露营地 ${inst.def.name}(uid=${u}) 超过地块营地数上限且格式不能入地面，已保留在未放置列表`);
                        }
                    } else {
                        nonCampUnits.push(u);
                    }
                }
                const res = this.inv.placeManyAuto(ground.uid, nonCampUnits, { allowSub: true });
                for (const uid of res.placed) {
                    const inst = this.inv.items.get(uid);
                    if (inst) rewards.push({ uid, id: inst.defId, name: inst.def.name });
                    placedRewardUids.push(uid);
                }
                for (const uid of res.unplaced) {
                    this.inv.markUnplaced(uid);
                    const name = this.inv.items.get(uid)?.def.name ?? '';
                    this.message(`地面没有足够空间放置 ${name}。`, 0xffc600);
                    this.noteWorld(`搜寻奖励 ${name}(uid=${uid}) 地面容量不足，已保留在未放置列表`);
                }
            }
        }

        // Minimap reveals (DM.ApplyEncounter lines 452-455).
        for (const mh of row.minimapHexes) {
            const key = `${mh.x},${mh.y}`;
            this.engine.revealedHexes.add(key);
            const tile = this.world.grid.getTile(mh.x, mh.y);
            if (tile && tile.exploredState === 2) tile.exploredState = 1;
            if (mh.label !== '') {
                this.engine.mapLabels.set(key, mh.label);
                this.world.labels.set(key, mh.label);
            } else {
                this.engine.mapLabels.delete(key);
            }
        }

        // Exclusive state detection (lines 3336-3369) + EXCLUSIVETREASURE (3442-3448).
        let hasReqs = false;
        for (const r of row.responses) {
            if (r.requirements.some((q) => q.amount > 0)) { hasReqs = true; break; }
        }
        this.exclusive = !hasReqs || row.id === 1;
        this.hasTreasureButton = (job.preTreasureLeaderCount > 0 || rewards.length > 0) && row.id !== 1;
        this.exclusiveTreasure = this.exclusive && this.hasTreasureButton;

        this.currentRow = row;
        this.view = view;
        this.world.updateStatus();

        this.history.push({
            eventId: row.id,
            name: view.name,
            desc: view.desc,
            type: view.type,
            conditionsAdded,
            conditionsRemoved,
            rewards,
            placedRewardUids,
            failedRemovals,
            dischargeToolUids,
            outcomeSource: source,
            siteRemovedUid,
            apAfter: this.world.movesLeft,
        });
        void this.dh;
    }

    // Normal HandleResponse: resolves rule (chance roll with real rng), generates
    // target m_vTreasure and m_vRemoveTreasure at HandleResponse time (lines 427-438).
    private doNormalHandle(selected: ScavItemRef[], roll: () => number, materialize: boolean): {
        targetId: number;
        matched: ScavItemRef[];
        rule: ResponseRule | null;
        preTreasureUnits: number[] | null;
        preTreasureLeaderCount: number;
        removeIds: string[] | null;
    } {
        const res = resolveNormalResponseRule(this.data, this.currentRow.responses, selected, this.ruleCtx(), roll);
        if (!materialize) {
            return { targetId: res.targetId, matched: res.matched, rule: res.rule, preTreasureUnits: null, preTreasureLeaderCount: 0, removeIds: null };
        }
        const target = this.data.encounters.get(res.targetId) ?? this.data.encounters.get(1)!;
        const loot = generateTreasureLoot(this.data, this.inv, target.treasureId, {
            param1: false,
            roll,
            onUnsupported: (m) => this.noteWorld(m),
        });
        const removeIds = rollTreasureIds(this.data, this.inv, target.removeTreasureId, { roll, onUnsupported: (m) => this.noteWorld(m) });
        return {
            targetId: target.id,
            matched: res.matched,
            rule: res.rule,
            preTreasureUnits: loot.allTopUids,
            preTreasureLeaderCount: loot.roots.length,
            removeIds,
        };
    }

    // GUIInventory.ConfirmResponse.
    confirm(): { ok: boolean; closed: boolean; reason?: string } {
        if (!this.open) return { ok: false, closed: true };
        const selected = [...this.selectedItems];
        const fromEvent = this.currentRow.id;

        let job: ApplyJob = { preTreasureUnits: null, preTreasureLeaderCount: 0, removeIds: null, removeSelectedUids: [], usedCharges: [] };
        let outcomeView: ActiveScavengeView;
        let outcomeSource = '';
        let siteRemovedUid: number | null = null;

        if (this.currentRow.type === 1) {
            // HandleScavengeResponse param2 = false when 90.10 is selected.
            let param2 = true;
            for (const item of selected) {
                if (item.id === '90.10') { param2 = false; break; }
            }
            const lightLevel = this.world.currentHex.type.lightLevels[this.world.timeOfDay] ?? 0;
            const captureBox: { value: ReturnType<ScavengeSession['doNormalHandle']> | null } = { value: null };
            const scavengeRuleLike: EncounterRow = { ...this.view.row, responses: this.currentRow.responses };
            const preview = computeScavengePreview(
                this.data,
                scavengeRuleLike,
                selected,
                {
                    ...this.ruleCtx(),
                    lightLevel,
                    minLightLevel: this.world.stats.stats.fMinLightLevel,
                    dmcCoeff: this.world.dmcCoefficient(this.world.currentHex),
                },
                (matched) => {
                    const norm = this.doNormalHandle(matched, this.rng, true);
                    captureBox.value = norm;
                    return { targetId: norm.targetId };
                },
            );
            this.lastPreview = preview;

            if (preview.branch === 'normal' || !param2) {
                if (preview.branch === 'normal' && captureBox.value) {
                    const norm = captureBox.value;
                    const row = this.data.encounters.get(norm.targetId) ?? this.data.encounters.get(1)!;
                    outcomeView = this.makeViewFromRow(row);
                    const selectedRemove = row.removeUsed ? norm.matched.filter((m) => m.uid != null).map((m) => m.uid!) : [];
                    job = {
                        preTreasureUnits: norm.preTreasureUnits,
                        preTreasureLeaderCount: norm.preTreasureLeaderCount,
                        removeIds: norm.removeIds,
                        removeSelectedUids: selectedRemove,
                        usedCharges: preview.usedCharges,
                    };
                    outcomeSource = 'HandleScavengeResponse->HandleResponse(normal)';
                } else {
                    // param2=false fall-through (rare; default clone preview without side effects).
                    const row = this.data.encounters.get(preview.defaultTargetId) ?? this.data.encounters.get(40)!;
                    outcomeView = this.makeViewFromRow(row);
                    job = {
                        preTreasureUnits: null,
                        preTreasureLeaderCount: 0,
                        removeIds: null,
                        removeSelectedUids: [],
                        usedCharges: preview.usedCharges,
                    };
                    outcomeSource = 'HandleScavengeResponse(param2=false preview clone)';
                }
            } else {
                const rollResult = computeScavengeRollOutcome(this.data, scavengeRuleLike, preview, {
                    ...this.ruleCtx(),
                    lightLevel,
                    minLightLevel: this.world.stats.stats.fMinLightLevel,
                    dmcCoeff: this.world.dmcCoefficient(this.world.currentHex),
                    campItemsOnTile: this.world.currentHex.type.campItems,
                    campCountOnTile: this.engine.campService.campCountOnHex(this.world.currentHex.index),
                    nowMs: this.now(),
                    lastRewardMs: this.rewardClockMs,
                    roll: this.rng,
                    generateLoot: (tableId, flags) => {
                        const r = generateTreasureLoot(this.data, this.inv, tableId, {
                            param1: flags.param1,
                            param2: flags.param2,
                            roll: this.rng,
                            onUnsupported: (m) => this.noteWorld(m),
                        });
                        return { roots: r.roots, allTopUids: r.allTopUids, stacks: r.stacks };
                    },
                    rootGroupOf: (uid) => this.inv.items.get(uid)?.def.group ?? 0,
                    scavLocUid: this.scavLocUid,
                    sitePoolContainsUid: (uid) => this.world.siteItemUids().includes(uid),
                });
                this.rewardClockMs = rollResult.lastRewardDeltaOrReset.lastRewardMs;
                this.world.lastRewardMs = this.rewardClockMs;

                if (rollResult.removedSiteFromPool && rollResult.removeSiteUid != null) {
                    if (this.world.removeSiteItemByUid(rollResult.removeSiteUid)) siteRemovedUid = rollResult.removeSiteUid;
                    else siteRemovedUid = null;
                }

                const baseOutcomeRow = this.data.encounters.get(rollResult.targetId) ?? this.data.encounters.get(1)!;
                const outcomeRow: EncounterRow = {
                    ...baseOutcomeRow,
                    name: rollResult.name, // line 630 m_strName = this.m_strName
                    desc: rollResult.desc,
                    image: rollResult.image,
                    conditionsRaw: rollResult.conditionsRaw,
                    treasureId: rollResult.treasureId,
                };
                outcomeView = this.makeViewFromRow(outcomeRow);
                job = {
                    preTreasureUnits: rollResult.treasureRootUids.length > 0 ? rollResult.treasureUnitUids : null,
                    preTreasureLeaderCount: rollResult.treasureRootUids.length,
                    removeIds: null,
                    removeSelectedUids: [],
                    usedCharges: rollResult.usedCharges,
                };
                if (rollResult.creatureAlert) {
                    this.world.alertScavengeCreatures(this.rng);
                    this.rewardClockMs = this.world.lastRewardMs;
                }
                outcomeSource = rollResult.accidentId != null ? `搜寻事故#${rollResult.accidentId}` : rollResult.foundLoot ? (rollResult.guaranteedReward ? '搜寻保底掉落' : '搜寻掉落') : '搜寻无掉落';
            }
        } else {
            const norm = this.doNormalHandle(selected, this.rng, true);
            const target = this.data.encounters.get(norm.targetId) ?? this.data.encounters.get(1)!;
            outcomeView = this.makeViewFromRow(target);
            const selectedRemove = target.removeUsed ? norm.matched.filter((m) => m.uid != null).map((m) => m.uid!) : [];
            const usedCharges: UsedToolCharge[] = norm.rule
                ? norm.matched.filter((m) => !m.isToken && !m.isSite && m.uid != null).map((m) => ({ ref: m, uses: norm.rule!.charges[0], hours: norm.rule!.charges[1], hexes: norm.rule!.charges[2] }))
                : [];
            job = {
                preTreasureUnits: norm.preTreasureUnits,
                preTreasureLeaderCount: norm.preTreasureLeaderCount,
                removeIds: norm.removeIds,
                removeSelectedUids: selectedRemove,
                usedCharges,
            };
            outcomeSource = `HandleResponse(事件${fromEvent}->${target.id})`;
        }

        // GUIInventory.ConfirmResponse lines 3547-3550: record m_objScavLoc when leaving 42 with group 103 item.
        if (fromEvent === 42 && selected.length > 0 && selected[0].def.group === 103 && selected[0].uid != null) {
            this.scavLocUid = selected[0].uid;
        }

        // ConfirmResponse line 3562: EndPlayerTurn(0, false) before NextEncounter/ApplyEncounter.
        this.world.endPlayerTurnZeroForEncounter();

        this.applyEntry(outcomeView, job, outcomeSource, siteRemovedUid);
        if (!this.open) return { ok: true, closed: true };
        if (this.currentRow.id === 1) {
            this.closeToMap('null-encounter');
            return { ok: true, closed: true };
        }
        return { ok: true, closed: false };
    }

    // Close UI back to map (safe non-destructive exit; no fake loot resolution).
    closeToMap(reason = 'ui-close'): void {
        this.open = false;
        this.selectedItems = [];
        this.availItems = [];
        this.world.mapVersion += 1;
        void reason;
    }

    // PlayState.ShowItems -> CheckAutoCloseEncounter (lines 3505-3515).
    // Only auto-closes EXCLUSIVETREASURE when HandleResponse(empty) returns NullEnc.
    checkAutoCloseOnShowItems(): void {
        if (!this.open || !this.exclusiveTreasure) return;
        const res = resolveNormalResponseRule(this.data, this.currentRow.responses, [], this.ruleCtx(), () => 0);
        if (res.targetId === 1) {
            this.closeToMap('auto-close-exclusivetreasure');
        }
    }

    toggleItem(key: string): { ok: boolean; moved: 'toSelected' | 'toAvail' } | { ok: false; reason: string } {
        const ai = this.availItems.findIndex((i) => i.key === key);
        if (ai >= 0) {
            const [ref] = this.availItems.splice(ai, 1);
            this.selectedItems.push(ref);
            return { ok: true, moved: 'toSelected' };
        }
        const si = this.selectedItems.findIndex((i) => i.key === key);
        if (si >= 0) {
            const [ref] = this.selectedItems.splice(si, 1);
            this.availItems.push(ref);
            return { ok: true, moved: 'toAvail' };
        }
        return { ok: false, reason: 'not-in-boxes' };
    }

    // Preview for UI text & bars without consuming Math.random or spawning loot.
    preview(): {
        text: string;
        targetName: string;
        targetId: number;
        bars: { loot: number; accident: number; creature: number; lootChance: number; accidentChance: number; creatureChance: number } | null;
    } {
        if (!this.currentRow || !this.view) return { text: '', targetName: '', targetId: 0, bars: null };
        const ctx = this.ruleCtx();
        if (this.currentRow.type === 1) {
            const lightLevel = this.world.currentHex.type.lightLevels[this.world.timeOfDay] ?? 0;
            const preview = computeScavengePreview(
                this.data,
                { ...this.view.row, responses: this.currentRow.responses },
                this.selectedItems,
                {
                    ...ctx,
                    lightLevel,
                    minLightLevel: this.world.stats.stats.fMinLightLevel,
                    dmcCoeff: this.world.dmcCoefficient(this.world.currentHex),
                },
                (matched) => {
                    const res = resolveNormalResponseRule(this.data, this.currentRow.responses, matched, ctx, () => 0);
                    return { targetId: res.targetId };
                },
            );
            if (preview.branch === 'normal') {
                return {
                    text: '目前所选的应对行动:\n' + preview.previewName,
                    targetName: preview.previewName,
                    targetId: preview.normalTargetId ?? 1,
                    bars: {
                        loot: preview.lootChanceTemp,
                        accident: preview.accidentChanceTemp,
                        creature: preview.creatureChanceTemp,
                        lootChance: preview.lootChanceTemp,
                        accidentChance: preview.accidentChanceTemp,
                        creatureChance: preview.creatureChanceTemp,
                    },
                };
            }
            return {
                text: '目前所选的应对行动:\n' + preview.previewName,
                targetName: preview.previewName,
                targetId: preview.defaultTargetId,
                bars: {
                    loot: preview.lootChanceTemp,
                    accident: preview.accidentChanceTemp,
                    creature: preview.creatureChanceTemp,
                    lootChance: preview.lootChanceTemp,
                    accidentChance: preview.accidentChanceTemp,
                    creatureChance: preview.creatureChanceTemp,
                },
            };
        }
        const res = resolveNormalResponseRule(this.data, this.currentRow.responses, this.selectedItems, ctx, () => 0);
        const target = this.data.encounters.get(res.targetId);
        return {
            text: '目前所选的应对行动:\n' + (target?.name ?? ''),
            targetName: target?.name ?? '',
            targetId: res.targetId,
            bars: null,
        };
    }

    // GUIInventory.UpdateResponseText: scavenge bars visibility depends on objEncounter.m_nType == TYPE_SCAVENGE.
    get showScavengeBars(): boolean {
        return this.currentRow.type === 1;
    }

    itemImage(item: ScavItemRef): string {
        return item.def.image;
    }

    itemDisplayDesc(item: ScavItemRef): string {
        if (this.currentRow.id === 42 && item.isSite) return item.def.desc;
        for (const opt of buildResponseOptions(this.data, this.currentRow.responses, this.poolRefs, this.ruleCtx())) {
            if (opt.key === item.key) return opt.desc;
        }
        return item.def.desc;
    }

    validateSelectedAgainstRule(rule: ResponseRule, items: ScavItemRef[]): boolean {
        return validatePlayerResponse(this.data, rule, items, this.ruleCtx()).ok;
    }

    targetPreconditions(targetId: number): boolean {
        return targetPreconditionsOk(this.data.encounters.get(targetId), this.ruleCtx());
    }

    snapshot(): Record<string, unknown> {
        const preview = this.preview();
        if (!this.currentRow || !this.view) {
            return {
                open: false,
                id: 0,
                type: 0,
                name: '',
                desc: '',
                image: '',
                exclusive: false,
                exclusiveTreasure: false,
                hasTreasureButton: false,
                showScavengeBars: false,
                availItems: [],
                selectedItems: [],
                responseText: '',
                preview: null,
                previewTargetId: 0,
                scavLocUid: this.scavLocUid,
                siteItemUids: this.world.siteItemUids(),
                lastScavengeEvent: this.history.length ? this.history[this.history.length - 1] : null,
                history: [],
                rewardClockMs: this.rewardClockMs,
                lastRewardMs: this.world.lastRewardMs,
            };
        }
        const keyToDesc = new Map<string, string>();
        for (const o of buildResponseOptions(this.data, this.currentRow.responses, this.poolRefs, this.ruleCtx())) keyToDesc.set(o.key, o.desc);
        const fmt = (i: ScavItemRef) => ({
            key: i.key,
            id: i.id,
            uid: i.uid,
            name: i.def.name,
            desc: this.currentRow.id === 42 && i.isSite ? i.def.desc : keyToDesc.get(i.key) ?? i.def.desc,
            image: i.def.image,
            isSite: !!i.isSite,
            isToken: !!i.isToken,
        });
        return {
            open: this.open,
            id: this.currentRow.id,
            type: this.currentRow.type,
            name: this.view.name,
            desc: this.view.desc,
            image: this.view.image,
            exclusive: this.exclusive,
            exclusiveTreasure: this.exclusiveTreasure,
            hasTreasureButton: this.hasTreasureButton,
            showScavengeBars: this.showScavengeBars,
            availItems: this.availItems.map(fmt),
            selectedItems: this.selectedItems.map(fmt),
            responseText: preview.text,
            preview: preview.bars ? { ...preview.bars } : null,
            previewTargetId: preview.targetId,
            dmcCoeff: this.world.dmcCoefficient(this.world.currentHex),
            scavLocUid: this.scavLocUid,
            siteItemUids: this.world.siteItemUids(),
            lastScavengeEvent: this.history.length ? this.history[this.history.length - 1] : null,
            history: this.history.map((h) => ({ ...h, rewards: [...h.rewards], placedRewardUids: [...h.placedRewardUids], conditionsAdded: [...h.conditionsAdded], conditionsRemoved: [...h.conditionsRemoved] })),
            rewardClockMs: this.rewardClockMs,
            lastRewardMs: this.world.lastRewardMs,
        };
    }
}
