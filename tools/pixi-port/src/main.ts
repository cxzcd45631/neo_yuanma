import { Application, Container } from 'pixi.js';
import { loadHtmlImage, releasePreloaderResources, ROOT } from './assets';
import { resources } from './resources';
import { DataHandler } from './data-handler';
import { Menu } from './menu';
import { Preloader } from './preloader';
import { preloadFonts } from './text';
import { OpeningEncounterScreen, type EncounterAdvance } from './encounter';
import { WorldMapScreen } from './world-screen';
import { GameOverScreen } from './game-over';
import { getHexNeighbors, getTimeOfDayHour, hexDistance, visibleFromReferenceSample } from './world-core';
import { SkillSelectionScreen, type SkillSelection } from './new-game';
import { EncounterEngine } from './game-state';
import { createScavengeProbes } from './probes';
import { buildGameData, type GameData } from './game-data';
import { chooseCreatureSource, sourceGroupCount, factionRep, canDetect, makeArrayRng } from './creature-world';
import { sampleWoundLevel, validatePlayerAttackMode, playerAttackModes } from './combat-preflight';
import { attackHitChance, retreatChance, previewAttackCheck, previewTripCheck } from './battle-runtime';
import { mapCreatureEquipmentReadOnly, previewEquipBestWeaponReadOnly } from './creature-equipment';
import { inputEnvironment, installInputEnvironment, logicalToClient } from './input';

const WIDTH = 1360;
const HEIGHT = 768;

type Phase = 'loading' | 'menu' | 'newgame' | 'encounter' | 'world' | 'gameover' | 'error';

async function boot(): Promise<void> {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const testFlags = window as unknown as {
        __PIXI_TEST_FAST_LOAD__?: boolean;
        __PIXI_TEST_NO_RENDER__?: boolean;
    };
    const fastLoad = testFlags.__PIXI_TEST_FAST_LOAD__ === true;
    const noRender = testFlags.__PIXI_TEST_NO_RENDER__ === true;
    (window as unknown as { __neoPortResources?: () => unknown }).__neoPortResources = () => resources.snapshot();
    const inputEnv = installInputEnvironment(canvas);
    const app = new Application();
    await app.init({
        canvas,
        width: WIDTH,
        height: HEIGHT,
        resolution: inputEnv.resolution,
        antialias: false,
        autoStart: false,
        preference: 'webgl',
        preserveDrawingBuffer: true,
        background: 0x000000,
    });
    if (noRender) app.ticker.remove(app.render, app);

    await preloadFonts();
    const missing = await loadHtmlImage(ROOT + 'assets/images/165_DataHandler_MissingImg.png');
    const dh = new DataHandler(missing, fastLoad);
    const preloader = await Preloader.create(__CONSTANTS__.version);
    app.stage.addChild(preloader.root);

    let phase: Phase = 'loading';
    let menu: Menu | null = null;
    let newGame: SkillSelectionScreen | null = null;
    let encounter: OpeningEncounterScreen | null = null;
    let worldScreen: WorldMapScreen | null = null;
    let gameOverScreen: GameOverScreen | null = null;
    let engine: EncounterEngine | null = null;
    let selection: SkillSelection | null = null;
    let last = performance.now();
    let errorText = '';
    let lastScreen = preloader.describe();

    const setPhase = (next: Phase) => {
        phase = next;
        canvas.dataset.phase = next;
    };

    const destroyScreen = (node: { root: Container; destroy: () => void } | null) => {
        if (!node) return;
        if (node.root.parent) app.stage.removeChild(node.root);
        node.destroy();
    };

    const returnToMenu = () => {
        destroyScreen(gameOverScreen);
        gameOverScreen = null;
        destroyScreen(worldScreen);
        worldScreen = null;
        destroyScreen(encounter);
        encounter = null;
        destroyScreen(newGame);
        newGame = null;
        engine = null;
        selection = null;
        menu = new Menu(canvas, dh, { onPlay: startNewGame });
        app.stage.addChild(menu.root);
        setPhase('menu');
    };

    const openGameOver = () => {
        if (!engine?.gameOver || gameOverScreen) return;
        destroyScreen(encounter);
        encounter = null;
        destroyScreen(worldScreen);
        worldScreen = null;
        gameOverScreen = new GameOverScreen(canvas, dh, engine.gameOver, { onReturnMenu: returnToMenu });
        app.stage.addChild(gameOverScreen.root);
        setPhase('gameover');
    };

    const onEncounterAdvance = (advance: EncounterAdvance) => {
        if (!engine || !selection) return;
        destroyScreen(encounter);
        encounter = null;
        if (advance.leftFacility) {
            const world = engine.initWorld();
            worldScreen = new WorldMapScreen(canvas, dh, engine, world, { onReturnMenu: returnToMenu });
            app.stage.addChild(worldScreen.root);
            setPhase('world');
            return;
        }
        // Next encounter in the same DM queue: GUIInventory.ApplyEncounter updates
        // the current panel; the port recreates the panel for the new event.
        encounter = new OpeningEncounterScreen(canvas, dh, engine, selection, {
            onConfirm: onEncounterAdvance,
        });
        app.stage.addChild(encounter.root);
        setPhase('encounter');
    };

    const openWorldEncounterScreen = () => {
        if (!engine || !selection || !worldScreen) return false;
        encounter = new OpeningEncounterScreen(canvas, dh, engine, selection, {
            onConfirm: onWorldEncounterAdvance,
        }, (selected) => engine!.confirmWorldEncounter(selected));
        app.stage.addChild(encounter.root);
        worldScreen.setInputBlocked(true);
        return true;
    };

    const onWorldEncounterAdvance = (advance: EncounterAdvance) => {
        if (!engine) return;
        destroyScreen(encounter);
        encounter = null;
        if (advance.nextEvent !== 1) {
            engine.world?.setPendingWorldEncounterCurrent(advance.nextEvent);
            openWorldEncounterScreen();
            return;
        }
        const step = engine.world?.advancePendingWorldEncounter() ?? { done: true, nextId: null };
        if (step.done || step.nextId == null) {
            worldScreen?.setInputBlocked(false);
            worldScreen?.sync();
            return;
        }
        if (step.nextId === 236) {
            engine.world?.consumePendingCombatEncounter();
            worldScreen?.setInputBlocked(false);
            worldScreen?.sync();
            return;
        }
        const begun = engine.beginWorldEncounter(step.nextId);
        if (!begun.ok) {
            engine.world?.failPendingWorldEncounter(begun.reason ?? '未知原因');
            worldScreen?.setInputBlocked(false);
            return;
        }
        openWorldEncounterScreen();
    };

    const maybeOpenWorldEncounter = () => {
        if (phase !== 'world' || !engine || !selection || !worldScreen || encounter) return;
        const pending = engine.world?.pendingWorldEncounter;
        if (!pending) return;
        if (pending.currentId === 236) {
            engine.world?.consumePendingCombatEncounter();
            worldScreen.setInputBlocked(false);
            worldScreen.sync();
            return;
        }
        const begun = engine.beginWorldEncounter(pending.currentId);
        if (!begun.ok) {
            engine.world?.failPendingWorldEncounter(begun.reason ?? '未知原因');
            return;
        }
        openWorldEncounterScreen();
    };

    const openSkillSelection = () => {
        destroyScreen(newGame);
        newGame = null;
        newGame = new SkillSelectionScreen(canvas, dh, {
            onConfirm: (chosen: SkillSelection) => {
                selection = chosen;
                engine = new EncounterEngine(dh, chosen);
                destroyScreen(newGame);
                newGame = null;
                encounter = new OpeningEncounterScreen(canvas, dh, engine, chosen, {
                    onConfirm: onEncounterAdvance,
                });
                app.stage.addChild(encounter.root);
                setPhase('encounter');
            },
        });
        app.stage.addChild(newGame.root);
        setPhase('newgame');
    };

    function startNewGame(): void {
        if (!menu) return;
        // GUIEscMenu.Play -> StartGame -> PlayState -> DM.Initialize/PANEL_SKILLS.
        destroyScreen(menu);
        menu = null;
        openSkillSelection();
    }

    const panelSnapshot = () => {
        if (encounter) {
            const worldPanel = worldScreen ? worldScreen.panelSnapshot() : null;
            return { ...encounter.panelSnapshot(), phase, worldPanel };
        }
        if (phase === 'world' && worldScreen) return worldScreen.panelSnapshot();
        return {
            active: 'none',
            inputBlocked: false,
            hudBlocked: false,
            phase,
            transitions: [],
            lastAction: null,
            scroll: { events: 0, last: null },
        };
    };

    const snapshot = () => ({
        phase,
        input: inputEnvironment()?.snapshot() ?? null,
        panel: panelSnapshot(),
        error: errorText || null,
        loading: {
            percent: dh.percent,
            complete: dh.bLoadingComplete,
            version: dh.m_strVersion,
            versionConst: __CONSTANTS__.version,
            stepsLoaded: dh.stepsLoaded,
            remaining: dh.nStepsRemaining,
            debugTail: dh.debugTail,
            debugCounter: dh.debugCounter,
            debug: dh.debug,
            debugLog: [...dh.debugLog],
            loadLog: [...dh.loadLog],
            tables: dh.tables,
            templateItems: { ...dh.templateItems },
            images: {
                total: dh.nDictIMGLength,
                loaded: dh.nDictIMGLoaded,
                failed: dh.imageErrors.length,
                failedNames: [...dh.imageErrors],
            },
            screen: lastScreen,
        },
        resources: resources.snapshot(),
        menu: menu ? menu.snapshot() : null,
        newGame: newGame ? newGame.snapshot() : null,
        encounter: encounter ? encounter.snapshot() : null,
        world: worldScreen ? worldScreen.snapshot() : null,
        gameOver: gameOverScreen ? gameOverScreen.snapshot() : null,
        gameOverPending: engine?.gameOver ? JSON.parse(JSON.stringify(engine.gameOver)) : null,
        history: engine ? { visited: [...engine.visited], transitions: [...engine.transitions] } : null,
    });

    let probeGameData: GameData | null = null;
    const probes = createScavengeProbes(() => (engine ? engine.data : (probeGameData ??= buildGameData(dh))), () => dh, () => engine);

    (window as unknown as { __neoPort: unknown }).__neoPort = {
        getState: () => {
            if (phase === 'world' && engine?.gameOver?.active) openGameOver();
            if (phase === 'world' && worldScreen) {
                worldScreen.sync();
                maybeOpenWorldEncounter();
            }
            return snapshot();
        },
        // V2-03: explicit UI synchronization stays separate from read-only queries.
        debugSyncUi: () => {
            if (phase === 'world' && engine?.gameOver?.active) openGameOver();
            if (phase === 'world' && worldScreen) {
                worldScreen.sync();
                maybeOpenWorldEncounter();
            }
            return { phase, hasWorld: !!worldScreen, gameOverActive: !!engine?.gameOver?.active };
        },
        debugForceWorldBlockedForTest: (kind = 'story', reason = '故障注入：世界阻断') => {
            const w = engine?.world;
            if (!w) return false;
            w.blocked = { triggerIds: [], encounterIds: [0], encounterId: 0, name: '故障注入阻断', triggerNames: [], kind, reason };
            worldScreen?.sync();
            return true;
        },
        debugQuery: (selector: string) => {
            switch (selector) {
                case 'phase':
                    return { phase, hasWorld: !!worldScreen, gameOverActive: !!engine?.gameOver?.active };
                case 'buttons':
                    return worldScreen ? worldScreen.queryButtons() : null;
                case 'battlePanel':
                    return worldScreen ? worldScreen.queryBattlePanel() : null;
                case 'worldSummary':
                    return worldScreen ? worldScreen.queryWorldSummary() : null;
                case 'transaction':
                    return worldScreen ? worldScreen.queryTransaction() : null;
                case 'inventory':
                    return worldScreen ? worldScreen.queryInventory() : null;
                case 'panel':
                    return panelSnapshot();
                case 'encounter':
                    return encounter ? encounter.snapshot() : null;
                case 'menu':
                    return menu ? menu.snapshot() : null;
                case 'newGame':
                    return newGame ? newGame.snapshot() : null;
                case 'flags': {
                    const flags = (window as unknown as { __PIXI_TEST_ACTIVE_FLAGS__?: unknown }).__PIXI_TEST_ACTIVE_FLAGS__ ?? null;
                    return flags;
                }
                default:
                    throw Error('Unknown debugQuery selector: ' + selector);
            }
        },
        scavengeProbes: probes,
        resources: () => resources.snapshot(),
        debugResourcePlayCue: (cue: string) => {
            resources.playSound(cue);
            return resources.snapshot();
        },
        clickButton: (key: string) => {
            // Test helper: click by logical center using the same pointer path.
            const state = snapshot();
            if (!menu) return false;
            const match = (
                state.menu as { buttons: { key: string; visible: boolean; x: number; y: number; width: number; height: number }[] }
            ).buttons.find((b) => b.key === key && b.visible);
            if (!match) return false;
            const pt = logicalToClient(canvas, match.x + match.width / 2, match.y + match.height / 2);
            const init = { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, button: 0, pointerType: 'mouse' };
            canvas.dispatchEvent(new PointerEvent('pointermove', init));
            canvas.dispatchEvent(new PointerEvent('pointerdown', init));
            canvas.dispatchEvent(new PointerEvent('pointerup', init));
            return true;
        },
        clickWorldButton: (key: string) => {
            if (!worldScreen) return false;
            const snap = worldScreen.snapshot() as { buttons?: Record<string, { x: number; y: number; width: number; height: number; visible: boolean }> };
            const match = snap.buttons?.[key];
            if (!match || !match.visible) return false;
            const pt = logicalToClient(canvas, match.x + match.width / 2, match.y + match.height / 2);
            const init = { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, button: 0, pointerType: 'mouse' };
            canvas.dispatchEvent(new PointerEvent('pointermove', init));
            canvas.dispatchEvent(new PointerEvent('pointerdown', init));
            canvas.dispatchEvent(new PointerEvent('pointerup', init));
            return true;
        },
        debugInputSnapshot: () => inputEnvironment()?.snapshot() ?? null,
        debugInputCancel: () => {
            window.dispatchEvent(new Event('blur'));
            canvas.dispatchEvent(new PointerEvent('pointercancel', {
                bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0,
            }));
            return inputEnvironment()?.snapshot() ?? null;
        },
        debugSetMonotonicNowForTest: (ms: number | null) => engine?.world?.debugSetMonotonicNowForTest(ms) ?? null,
        debugTensionClockState: () => engine?.world?.debugTensionClockState() ?? null,
        debugWorldAddCondition: (id: number) => {
            if (!engine) return false;
            engine.worldAddConditionForTest(id);
            return true;
        },
        debugWorldRemoveCondition: (id: number) => {
            if (!engine) return false;
            engine.worldRemoveConditionForTest(id);
            return true;
        },
        debugSetMoney: (value: number) => {
            if (!engine || !Number.isFinite(value)) return engine?.money ?? null;
            engine.money = value;
            worldScreen?.sync();
            return engine.money;
        },
        debugBarterMode: () => (engine ? engine.barterModeAtCurrentHex() : null),
        debugBarterPrice: (uid: number, options?: { wholeStack?: boolean; count?: number } | boolean) => {
            if (!engine) return null;
            if (typeof options === 'boolean') return engine.itemTotalValue(uid, options);
            if (options) return engine.barterPriceFor(uid, options);
            return engine.itemTotalValue(uid);
        },
        debugBarterSell: (uid: number, dest?: { x?: number; y?: number }, options?: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail'; wholeStack?: boolean; count?: number }) =>
            (engine ? engine.sellItemToShop(uid, dest, options) : null),
        debugBarterBuy: (uid: number, dest?: { type: 'slot'; slotIndex: number } | { type: 'container'; containerUid: number; x?: number; y?: number; auto?: boolean }, options?: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail'; wholeStack?: boolean; count?: number }) =>
            (engine ? engine.buyItemFromShop(uid, dest, options) : null),
        debugRestockShops: (rolls: number[] = [], options?: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail' }) =>
            (engine ? engine.debugRestockShopsForTest(rolls, options) : null),
        debugLastTriggerScreening: () => engine?.world?.lastTriggerScreening
            ? JSON.parse(JSON.stringify(engine.world.lastTriggerScreening)) : null,
        debugLastEncounterQueueAudit: () => engine?.world?.lastEncounterQueueAudit
            ? JSON.parse(JSON.stringify(engine.world.lastEncounterQueueAudit)) : null,
        debugEncounterKind: (id: number) => (engine ? engine.encounterKind(id) : null),
        debugEncounterQueueKind: (id: number) => (engine ? engine.encounterQueueKind(id) : null),
        debugWorldEncounterIssue: (id: number) => (engine ? engine.worldEncounterIssue(id) : null),
        debugWorldEncounterBegin: (id: number, options?: { fault?: 'apply-throw' | 'validate-fail' }) =>
            engine ? engine.beginWorldEncounter(id, options) : null,
        debugWorldEncounterConfirm: (selected: { id: string; desc: string; uid?: number; key?: string }[], options?: { fault?: 'apply-throw' | 'validate-fail' }) =>
            engine ? engine.confirmWorldEncounter(selected, options) : null,
        debugSpawnGroundItem: (defId: string, count = 1, hexKey?: string) => {
            if (!engine) return null;
            return engine.debugSpawnGroundItem(defId, count, hexKey);
        },
        debugConsumeInstance: (uid: number) => {
            if (!engine) return null;
            return engine.debugConsumeInstance(uid);
        },
        debugRemoveByDefId: (id: string, opts: { scope?: 'player' | 'ground'; hexKey?: string; count?: number; uid?: number }) => {
            if (!engine) return null;
            return engine.debugRemoveByDefId(id, opts);
        },
        debugEnterEncounter: (id: number, selectedForRemoval: { id: string; count: number; uid?: number; key?: string }[]) => {
            if (!engine) return null;
            engine.debugEnterEncounterForTest(id, selectedForRemoval);
            return true;
        },
        debugSpawnFullItem: (defId: string, placeOnGround = true, hexKey?: string) =>
            (engine ? engine.debugSpawnFullItemForTest(defId, placeOnGround, hexKey) : []),
        debugSetSunlightEnv: (bOvercast: boolean, timeOfDay: number) => { engine?.debugSetSunlightEnv(bOvercast, timeOfDay); return true; },
        debugCraftOpen: () => { worldScreen?.craftPanelPublic().open(); return true; },
        debugCraftClose: () => { worldScreen?.craftPanelPublic().close(); return true; },
        debugCraftRefresh: () => { if (engine) engine.getCraftSession().checkRecipe(); worldScreen?.debugCraftRefresh(); return true; },
        debugCraftAddKey: (key: string, pos?: { x: number; y: number }) => {
            if (!engine) return null;
            const r = engine.getCraftSession().addToIngredients(key, pos);
            worldScreen?.debugCraftRefresh();
            return r;
        },
        debugCraftRemoveKey: (key: string) => {
            if (!engine) return null;
            const r = engine.getCraftSession().removeFromIngredients(key);
            worldScreen?.debugCraftRefresh();
            return r;
        },
        debugFindUnknownHint: () => (engine ? engine.debugFindUnknownHintForTest() : null),
        debugSetItemDurabilityForTest: (uid: number, d: number) => (engine ? engine.debugSetItemDurabilityForTest(uid, d) : false),
        debugSetItemIdentifiedForTest: (uid: number, identified: boolean) => (engine ? engine.debugSetItemIdentifiedForTest(uid, identified) : false),
        debugCraftConfirm: (options?: { fault?: 'apply-throw' | 'validate-fail' }) => {
            if (!engine) return null;
            const r = engine.getCraftSession().confirmCraft(options);
            worldScreen?.debugCraftRefresh();
            return r;
        },
        debugCraftQuick: (recipeId: number) => {
            if (!engine) return null;
            const r = engine.getCraftSession().quickRecipe(recipeId);
            worldScreen?.debugCraftRefresh();
            return r;
        },
        debugLearnRecipe: (id: number) => {
            if (!engine) return false;
            engine.learnRecipe(id);
            return true;
        },
        debugCraftSessionSnapshot: () => (engine ? engine.getCraftSession().snapshot() : null),
        debugRewardOwnershipAudit: () => {
            if (!engine) return null;
            const inv = engine.inv.ownershipAudit();
            const w = engine.world;
            const death = w?.battleLastAIDeath ?? null;
            const invalidDrops: { uid: number; reason: string }[] = [];
            if (death) {
                const seenDrop = new Set<number>();
                for (const drop of death.drops) {
                    if (seenDrop.has(drop.uid)) invalidDrops.push({ uid: drop.uid, reason: 'duplicate drop uid' });
                    seenDrop.add(drop.uid);
                    const item = engine.inv.items.get(drop.uid);
                    if (!item) { invalidDrops.push({ uid: drop.uid, reason: 'missing drop item' }); continue; }
                    const container = engine.inv.items.get(drop.containerUid);
                    if (!container) invalidDrops.push({ uid: drop.uid, reason: 'missing drop container' });
                    else if (!container.contents.includes(drop.uid))
                        invalidDrops.push({ uid: drop.uid, reason: 'drop missing from container.contents' });
                    if (item.parentUid !== drop.containerUid)
                        invalidDrops.push({ uid: drop.uid, reason: `parentUid ${item.parentUid} != ${drop.containerUid}` });
                    if (!Number.isFinite(item.durability))
                        invalidDrops.push({ uid: drop.uid, reason: 'non-finite durability' });
                }
                for (const entry of [...death.corpseTreasure.generatedUids, ...death.aiItems.rootUids]) {
                    if (!seenDrop.has(entry)) invalidDrops.push({ uid: entry, reason: 'root uid missing from drops' });
                }
            }
            return {
                ok: inv.ok && invalidDrops.length === 0,
                inventory: inv,
                lastAIDeath: death ? {
                    creatureId: death.creatureId, templateId: death.templateId, corpseId: death.corpseId,
                    dropCount: death.drops.length,
                    generatedUids: [...death.corpseTreasure.generatedUids],
                    aiRootUids: [...death.aiItems.rootUids],
                    invalidDrops,
                } : null,
            };
        },
        debugInventoryInvariants: () => {
            if (!engine) return null;
            return engine.debugInventoryInvariants();
        },
        debugMoveItemToContainer: (uid: number, containerUid: number, opts: { x?: number; y?: number; auto?: boolean; wholeStack?: boolean; count?: number; rotations?: number } = {}) => {
            if (!engine) return null;
            return engine.debugMoveItemToContainer(uid, containerUid, opts);
        },
        debugMoveItemToSlot: (uid: number, slotIndex: number, opts: { wholeStack?: boolean; count?: number; rotations?: number } = {}) => {
            if (!engine) return null;
            return engine.debugMoveItemToSlot(uid, slotIndex, opts);
        },
        debugMoveItemToGround: (uid: number, hexKey?: string, opts: { wholeStack?: boolean; count?: number; rotations?: number } = {}) => {
            if (!engine) return null;
            return engine.debugMoveItemToGround(uid, hexKey, opts);
        },
        debugRotateItem: (uid: number, delta = 90, opts: { wholeStack?: boolean } = {}) => {
            if (!engine) return null;
            return engine.debugRotateItem(uid, delta, opts);
        },
        debugSetItemRotation: (uid: number, rotation: number, opts: { wholeStack?: boolean } = {}) => {
            if (!engine) return null;
            return engine.debugSetItemRotation(uid, rotation, opts);
        },
        debugCanStackOnItem: (movingUid: number, targetUid: number) => {
            if (!engine) return 0;
            return engine.debugCanStackOnItem(movingUid, targetUid);
        },
        debugStackGroup: (uid: number) => {
            if (!engine) return null;
            return engine.debugStackGroup(uid);
        },
        debugStackCount: (uid: number) => {
            if (!engine) return 0;
            return engine.debugStackCount(uid);
        },
        debugSplitStack: (uid: number, count: number, dest?: { containerUid: number; x?: number; y?: number; auto?: boolean } | { slotIndex: number }) => {
            if (!engine) return null;
            return engine.debugSplitStack(uid, count, dest);
        },
        debugMergeStack: (uid: number, targetUid: number) => {
            if (!engine) return null;
            return engine.debugMergeStack(uid, targetUid);
        },
        debugContainerFit: (containerUid: number, uid: number, pos: { x: number; y: number } | null = null, opts: { movingUids?: number[]; rotations?: number } = {}) => {
            if (!engine) return null;
            return engine.debugContainerFit(containerUid, uid, pos, opts);
        },
        debugMapAudit: () => (worldScreen ? worldScreen.debugMapAudit() : null),
        debugCharacterMetadata: () => {
            if (!engine || !engine.world) return null;
            const summary = engine.summary();
            return {
                playerName: engine.playerName,
                skills: [...engine.skills],
                traits: [...engine.traits],
                knownRecipeIds: [...engine.knownRecipeIds],
                startHex: { ...engine.startHex },
                knownRecipes: summary.knownRecipes,
                stats: { ...engine.world.stats.stats },
                derivedStats: { ...engine.world.derivedStats },
                activeConditionIds: summary.activeConditionIds,
            };
        },
        debugScavengeOpen: () => (worldScreen ? worldScreen.debugScavengeOpen() : false),
        debugScavengeToggle: (key: string) => (worldScreen ? worldScreen.debugScavengeToggle(key) : false),
        debugScavengeConfirm: () => { worldScreen?.debugScavengeConfirm(); return true; },
        debugScavengeClose: () => { worldScreen?.debugScavengeClose(); return true; },
        debugScavengeEnterRow: (id: number) => (worldScreen ? worldScreen.debugScavengeEnterRow(id) : false),
        debugToolWearForTest: (uid: number, durability: number, uses: number, hours: number) => (engine ? engine.debugToolWearForTest(uid, durability, uses, hours) : false),
        debugUseItemNew: (uid: number, targetSlot: number, options?: { fault?: 'apply-throw' | 'validate-fail' }) => (engine ? engine.debugUseItemNew(uid, targetSlot, options) : null),
        debugDressWound: (uid: number, woundId: number) => (engine ? engine.debugDressWound(uid, woundId) : null),
        debugUndressWoundToGround: (uid: number) => (engine ? engine.debugUndressWoundToGround(uid) : null),
        debugCanUseOnSlot: (uid: number, targetSlot: number) => (engine ? engine.canUseItemOnSlot(uid, targetSlot) : false),
        debugCreateItemForTest: (defId: string, count = 1) => (engine ? engine.debugCreateItemForTest(defId, count) : []),
        debugStartingEquipmentAudit: () => (engine ? engine.debugStartingEquipmentAudit() : null),
        debugStartingEquipmentTransactionForTest: (options: {
            rolls?: number[]; fault?: 'apply-throw' | 'validate-fail';
            overrides?: { removeItem?: string; removeSlot?: number };
        } = {}) => (engine ? engine.debugStartingEquipmentTransactionForTest(options) : null),
        debugSetWoundFieldsForTest: (woundId: number, patch: Record<string, number | boolean>) => (engine ? engine.debugSetWoundFieldsForTest(woundId, patch as Parameters<EncounterEngine['debugSetWoundFieldsForTest']>[1]) : false),
        debugWoundAudit: () => (engine ? engine.wounds.auditLog() : []),
        debugClearWoundAudit: () => { engine?.wounds.clearAuditLog(); return true; },
        debugDamageWoundForTest: (woundId: number, blunt: number, cut: number) => (engine ? engine.debugDamageWoundForTest(woundId, blunt, cut) : false),
        debugWoundEndTurnOneForTest: (woundId: number, hours = 1) => (engine ? engine.debugWoundEndTurnOneForTest(woundId, hours) : null),
        debugSocketItemDefOnWound: (defId: string, woundId: number) => (engine ? engine.debugSocketItemDefOnWoundForTest(defId, woundId) : null),
        debugAdvanceDateHours: (hours: number) => { engine?.debugAdvanceDateHoursForTest(hours); return true; },
        debugInitialRestockDraws: () => engine?.world?.initialRestockDraws ?? 0,
        debugAdvanceWorldTurns: (hours: number) => { engine?.debugAdvanceWorldTurnsForTest(hours); return true; },
        debugTimeDegradeWorld: () => { engine?.onEndDMTurnTimeDegrade(); worldScreen?.sync(); return true; },
        debugCreatureRules: (x: number, y: number, rolls: number[]) => {
            const w = engine?.world;
            if (!w) return null;
            const tile = w.grid.getTile(x, y);
            if (!tile) return null;
            const q = [...rolls];
            const rng = () => q.shift() ?? 0.5;
            const s = chooseCreatureSource(engine!.data.creatures, tile, rng);
            return s ? { sourceId: s.id, creatureId: s.creatureId, count: sourceGroupCount(s, rng) } : null;
        },
        debugCreatureSpawn: (templateId: number, x: number, y: number, rolls: number[] = []) => {
            const w = engine?.world;
            if (!w) return null;
            const t = w.grid.getTile(x, y);
            if (!t) return null;
            const q = [...rolls];
            const c = w.ai.spawn(templateId, t, () => q.shift() ?? 0.5);
            worldScreen?.sync();
            return c ? { id: c.id, templateId: c.templateId, faction: c.faction, col: c.col, row: c.row,
                factionToPlayer: factionRep(c, 0), conditions: [...c.conditions] } : null;
        },
        debugCreatureGroup: (sourceId: number, x: number, y: number, rolls: number[] = []) => {
            const w = engine?.world;
            if (!w) return null;
            const t = w.grid.getTile(x, y);
            if (!t) return null;
            const q = [...rolls];
            const created = w.ai.spawnGroup(sourceId, t, () => q.shift() ?? 0.5);
            worldScreen?.sync();
            return created.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row }));
        },
        debugCreatureStep: (rolls: number[]) => {
            const w = engine?.world;
            if (!w) return null;
            // Legacy AI preflight fixture: blocked turns historically used 0.5
            // after the supplied sequence; keep that fixture behavior while
            // combat confirm/transactions use the strict exhaustion path.
            const q = [...rolls];
            while (q.length < 64) q.push(0.5);
            const rng = makeArrayRng(q);
            w.endTurn(rng);
            worldScreen?.sync();
            return { blocked: w.blocked, rngCursor: rng.snapshot(),
                creatures: w.ai.creatures.map((c) => ({ id: c.id, col: c.col, row: c.row, movesLeft: c.movesLeft })) };
        },
        debugCreatureTension: (rolls: number[]) => {
            const w = engine?.world;
            if (!w) return null;
            const q = [...rolls];
            const count = w.createTensionNow(() => q.shift() ?? 0.5);
            worldScreen?.sync();
            return count;
        },
        debugCreatureAddCondition: (id: number, conditionId: number, rolls: number[] = []) => {
            const w = engine?.world;
            if (!w) return false;
            const ok = w.debugAddAIConditionForTest(id, conditionId, rolls);
            worldScreen?.sync();
            return ok;
        },
        debugCreaturePatch: (id: number, patch: { movesLeft?: number; sleepDebt?: number; foodDebt?: number; waterDebt?: number;
            hoursSlept?: number; detectionLevel?: number; asleep?: boolean; headHomeSleep?: boolean; headHomeLoot?: boolean; lastFailTimer?: number;
            lastFail?: { x: number; y: number } | null; conditions?: number[]; leader?: number; faction?: number;
            factionRep?: Record<string, number>; replaceFactionRep?: boolean;
            waypoints?: { x: number; y: number; encounterId: number }[]; home?: { x: number; y: number };
            vitals?: { blood?: number; immune?: number; pain?: number; coreTemp?: number };
            wounds?: Record<string, unknown> | null; initialWoundUnresolved?: boolean }) => {
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            if (!w || !c) return false;
            if (patch.movesLeft != null) c.movesLeft = patch.movesLeft;
            if (patch.sleepDebt != null) c.sleepDebt = patch.sleepDebt;
            if (patch.foodDebt != null) c.foodDebt = patch.foodDebt;
            if (patch.waterDebt != null) c.waterDebt = patch.waterDebt;
            if (patch.hoursSlept != null) c.hoursSlept = patch.hoursSlept;
            if (patch.detectionLevel != null) c.detectionLevel = patch.detectionLevel;
            if (patch.asleep != null) c.asleep = patch.asleep;
            if (patch.headHomeSleep != null) c.headHomeSleep = patch.headHomeSleep;
            if (patch.headHomeLoot != null) c.headHomeLoot = patch.headHomeLoot;
            if (patch.lastFailTimer != null) c.lastFailTimer = patch.lastFailTimer;
            if (patch.lastFail !== undefined) c.lastFail = patch.lastFail ? { ...patch.lastFail } : null;
            if (patch.conditions) {
                c.conditions = [...patch.conditions];
                const wholeHour = engine ? Math.floor(engine.date.hour) : 0;
                const nowMs = engine ? Date.UTC(engine.date.year, engine.date.month - 1, engine.date.day, wholeHour) + (engine.date.hour - wholeHour) * 3600000 : 0;
                const nextTimers: Record<number, number> = {};
                for (const id of c.conditions) {
                    const def = engine?.data.conditions.get(id);
                    if (def && def.duration > 0) nextTimers[id] = c.conditionStartMs[id] ?? nowMs;
                }
                c.conditionStartMs = nextTimers;
            }
            if (patch.leader != null) c.leader = patch.leader;
            if (patch.faction != null) c.faction = patch.faction;
            if (patch.factionRep) {
                if (patch.replaceFactionRep) c.factionRep.clear();
                for (const [faction, value] of Object.entries(patch.factionRep)) {
                    if (Number.isFinite(Number(faction)) && Number.isFinite(value)) c.factionRep.set(Number(faction), value);
                }
            }
            if (patch.waypoints) c.waypoints = patch.waypoints.map((p) => ({ ...p }));
            if (patch.home) c.home = { ...patch.home };
            if (patch.vitals) Object.assign(c.vitals, patch.vitals);
            if (patch.wounds !== undefined) c.wounds = patch.wounds ? JSON.parse(JSON.stringify(patch.wounds)) : null;
            if (patch.initialWoundUnresolved !== undefined) c.initialWoundUnresolved = patch.initialWoundUnresolved;
            worldScreen?.sync();
            return true;
        },
        debugCreatureCanEnterFor: (id: number, x: number, y: number) => {
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            return w && c ? w.ai.canCreatureEnter(c, w.grid.getTile(x, y)) : null;
        },
        debugCreatureCanEnter: (x: number, y: number) => {
            const w = engine?.world;
            return w ? w.ai.canEnter(w.grid.getTile(x, y)) : null;
        },
        debugCreatureScent: (x: number, y: number, scent: number, owner: string | null) => {
            const t = engine?.world?.grid.getTile(x, y);
            if (!t || !Number.isFinite(scent)) return false;
            t.scent = Math.max(0, scent); t.scentOwner = owner;
            return true;
        },
        debugCreatureDecayScent: (hours: number, raining: boolean) => {
            const w = engine?.world;
            if (!w || hours < 0) return false;
            w.ai.decayScent(hours, raining);
            return true;
        },
        debugCreatureTile: (x: number, y: number) => {
            const w = engine?.world;
            const t = w?.grid.getTile(x, y);
            return w && t ? { scent: t.scent, owner: t.scentOwner ?? null, barter: t.barterTile ?? 0,
                code: t.code, cost: t.type.terrainCost, passable: t.type.passable,
                forbidden: w.ai.forbidden.get(`${x},${y}`) ?? 0 } : null;
        },
        debugCreatureDetect: (id: number) => {
            // Read-only parity probe: same CanSeeCreature formula as the map renderer.
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            return w && c ? w.canSeeCreature(c) : null;
        },
        debugResetUsSpotted: (actorId: 'player' | string = 'player') => {
            engine?.world?.resetUsSpottedForActor(actorId);
            worldScreen?.sync();
            return true;
        },
        // Isolated hypothetical preview options: actual contact never overrides sight or mode.
        debugCombatPreview: (id: number, action: 'attack' | 'retreat' = 'attack', pairRoll?: number,
            sample?: { canSeeTarget?: boolean; requestedModeId?: number }) =>
            engine?.world?.previewCreatureAction(id, action, pairRoll, sample) ?? null,
        debugCreateBattleAtCurrentHex: (rolls: number[]) => {
            const q = [...rolls];
            const b = engine?.world?.createBattleAtCurrentHex(() => q.shift() ?? 0.5) ?? null;
            worldScreen?.sync();
            return b;
        },
        debugBattleOptions: (id: number) => engine?.world?.battleOptions(id) ?? [],
        debugBattleOptionRanges: (actor: 'player' | number) => engine?.world?.battleOptionRanges(actor) ?? null,
        debugBattleMoveCheck: (actor: 'player' | number, moveId: string, roll?: number) => {
            const result = engine?.world?.battleMoveCheck(actor, moveId, roll) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionMoveAudit: (actor: 'player' | number, moveId: string, roll?: number) => {
            const result = engine?.world?.runCombatTransactionMoveAudit(actor, moveId, roll) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugTryBattleMove: (id: number, moveId: string) => {
            const result = engine?.world?.tryBattleMove(id, moveId) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionCreate: (rolls: number[]) => {
            const result = engine?.world?.runCombatTransactionCreate(rolls) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionBattleAdd: (creatureId: number, rolls: number[] = [],
            options: { fault?: 'apply-throw' | 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionBattleAdd(creatureId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionBattleRemove: (actor: 'player' | number,
            options: { fault?: 'apply-throw' | 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionBattleRemove(actor, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionHostileQueue: (rolls: number[] = [],
            options: { fault?: 'apply-throw' | 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionHostileQueue(rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugHostileBattleQueueAudit: () => engine?.world?.hostileQueueAudit() ?? null,
        debugCombatTransactionMove: (id: number, moveId: string) => {
            const result = engine?.world?.runCombatTransactionMove(id, moveId) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionFormula: (input: {
            attack?: Parameters<typeof previewAttackCheck>[0];
            trip?: Parameters<typeof previewTripCheck>[0];
        }) => {
            const result = engine?.world?.runCombatTransactionFormula(input) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactions: () => engine?.world?.combatTransactions.map((r) => ({ ...r })) ?? [],
        debugCombatTransactionAttackCheck: (actor: 'player' | number, moveId: string, rolls: number[],
            fault?: 'apply-throw' | 'validate-fail') => {
            const result = engine?.world?.runCombatTransactionAttackCheck(actor, moveId, rolls, fault) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionAIWound: (creatureId: number, rolls: number[],
            options: { modeId?: number; fault?: 'apply-throw' | 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionAIWound(creatureId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionPlayerAttack: (actor: 'player' | number, moveId: string, rolls: number[],
            options: { fault?: 'apply-throw' | 'validate-fail' | 'drop-fail'; targetId?: string } = {}) => {
            const result = engine?.world?.runCombatTransactionPlayerAttack(actor, moveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionEndDMTurn: (rolls: number[],
            options: { fault?: 'apply-throw' | 'validate-fail' | 'drop-fail' | 'save-delete-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionEndDMTurn(rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionAIAttack: (creatureId: number, moveId: string, rolls: number[],
            options: { fault?: 'apply-throw' | 'validate-fail' | 'save-delete-fail' | 'unrelated-wound'; targetId?: string } = {}) => {
            const result = engine?.world?.runCombatTransactionAIAttack(creatureId, moveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionOrderAudit: (playerMoveId: string, aiMoveId: string) => {
            const result = engine?.world?.runCombatTransactionOrderAudit(playerMoveId, aiMoveId) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionAISelection: (creatureId: number, rolls: number[] = [], options: {
            fault?: 'apply-throw' | 'validate-fail';
            overrides?: { movePriorities?: Record<string, number>; removeMoves?: string[]; disableAllMoves?: boolean };
        } = {}) => {
            const result = engine?.world?.runCombatTransactionAISelection(creatureId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugBattleSetLeader: (playerLeader: number | null, aiLeader?: number | null) => {
            const battle = engine?.world?.battle;
            if (!battle) return false;
            if (playerLeader !== null && !Number.isFinite(playerLeader)) return false;
            const player = battle.combatants.find((a) => a.id === 'player');
            const ai = battle.combatants.find((a) => a.id.startsWith('ai:'));
            if (!player || !ai) return false;
            player.leader = playerLeader;
            if (aiLeader !== undefined) {
                if (aiLeader !== null && !Number.isFinite(aiLeader)) return false;
                ai.leader = aiLeader;
            }
            battle.orderVerified = battle.combatants.every((a) => a.leader != null);
            if (battle.orderVerified) battle.combatants.sort((a, b) => (b.leader ?? 0) - (a.leader ?? 0));
            worldScreen?.sync();
            return battle.orderVerified;
        },
        debugCombatTransactionExchange: (playerMoveId: string, rolls?: number[], options: {
            fault?: 'apply-throw' | 'validate-fail' | 'second-action-fail' | 'drop-fail' | 'save-delete-fail';
            overrides?: { movePriorities?: Record<string, number>; removeMoves?: string[]; disableAllMoves?: boolean };
        } = {}) => {
            const result = engine?.world?.confirmBattleExchange(playerMoveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionResponse: (playerMoveId: string, rolls?: number[], options: {
            fault?: 'apply-throw' | 'validate-fail' | 'second-action-fail' | 'end-turn-fail' | 'end-dm-turn-fail' | 'drop-fail' | 'save-delete-fail';
            overrides?: { movePriorities?: Record<string, number>; removeMoves?: string[]; disableAllMoves?: boolean };
            items?: unknown[];
        } = {}) => {
            const result = engine?.world?.confirmBattleResponse(playerMoveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugSetCombatUiRolls: (rolls: number[] | null) => {
            worldScreen?.setBattleUiRolls(rolls);
            return true;
        },
        debugCombatTransactionMovement: (actor: 'player' | number, moveId: string, rolls: number[] = [],
            options: { opponentMoveId?: string; fault?: 'apply-throw' | 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionMovement(actor, moveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionBattleExit: (actor: 'player' | number, moveId: string, rolls: number[] = [],
            options: { fault?: 'apply-throw' | 'validate-fail'; targetId?: string } = {}) => {
            const result = engine?.world?.runCombatTransactionBattleExit(actor, moveId, rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionDeathAudit: (options: { fault?: 'validate-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionDeathAudit(options.fault) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionAIDeath: (rolls: number[] = [],
            options: { fault?: 'apply-throw' | 'validate-fail'; creatureId?: number } = {}) => {
            const result = engine?.world?.runCombatTransactionAIDeath(rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugCombatTransactionPlayerDeath: (rolls: number[] = [],
            options: { fault?: 'apply-throw' | 'validate-fail' | 'save-delete-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionPlayerDeath(rolls, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugSaveGame: (options: { fault?: 'apply-throw' | 'validate-fail' | 'write-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionSave(options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugLoadGame: (options: { fault?: 'apply-throw' | 'validate-fail' | 'migration-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionLoad(undefined, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugLoadGameRaw: (raw: string, options: { fault?: 'apply-throw' | 'validate-fail' | 'migration-fail' } = {}) => {
            const result = engine?.world?.runCombatTransactionLoad(raw, options) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugReadSaveGameRaw: () => {
            try { return localStorage.getItem('nsSGv1'); } catch { return null; }
        },
        debugDeleteSaveGame: () => engine?.deleteSaveGame() ?? null,
        debugGameOverState: () => gameOverScreen?.snapshot() ?? (engine?.gameOver ? JSON.parse(JSON.stringify(engine.gameOver)) : null),
        debugGameOverAftermath: () => {
            if (!engine) return null;
            const w = engine.world;
            return {
                alive: engine.alive,
                deathReason: engine.deathReason,
                gameStats: engine.gameStats ? JSON.parse(JSON.stringify(engine.gameStats)) : null,
                gameOver: engine.gameOver ? JSON.parse(JSON.stringify(engine.gameOver)) : null,
                battlePresent: w ? w.battle !== null : null,
                battleEntry: w?.battleEntry ? JSON.parse(JSON.stringify(w.battleEntry)) : null,
                blocked: w?.blocked ? JSON.parse(JSON.stringify(w.blocked)) : null,
                creatures: w ? w.ai.creatures.map((c) => ({
                    id: c.id, col: c.col, row: c.row, conditions: [...c.conditions],
                    blood: c.vitals.blood, wounds: c.wounds,
                })) : [],
                conditions: [...engine.conditions.entries()].filter(([, n]) => n > 0)
                    .map(([id]) => id).sort((a, b) => a - b),
                date: { ...engine.date },
                turns: w?.turns ?? null,
                movesLeft: w?.movesLeft ?? null,
                inventory: engine.inv.snapshot(),
                wounds: engine.wounds.snapshot(),
                battleLastPlayerDeath: w?.battleLastPlayerDeath
                    ? JSON.parse(JSON.stringify(w.battleLastPlayerDeath)) : null,
                pendingWorldEncounter: w?.pendingWorldEncounter
                    ? JSON.parse(JSON.stringify(w.pendingWorldEncounter)) : null,
                pendingEncounters: w ? [...w.pendingEncounters] : [],
                combatEncounterQueue: w ? [...w.combatEncounterQueue] : [],
                consumedTriggers: [...engine.consumedTriggers],
                remainingTriggerCount: w ? w.remainingTriggers.length : null,
                battleLastResponse: w?.battleLastResponse
                    ? JSON.parse(JSON.stringify(w.battleLastResponse)) : null,
            };
        },
        debugBattleSetAllLeaders: (leaders: number[] | Record<string, number>) => {
            const battle = engine?.world?.battle;
            if (!battle) return false;
            for (const a of battle.combatants) {
                let value: number | undefined;
                if (Array.isArray(leaders)) {
                    value = leaders[battle.combatants.indexOf(a)];
                } else {
                    value = leaders[a.id] ?? (a.creatureId != null ? leaders[String(a.creatureId)] : undefined);
                }
                if (value == null || !Number.isFinite(value)) return false;
                a.leader = value;
            }
            battle.orderVerified = battle.combatants.every((a) => a.leader != null);
            if (battle.orderVerified) battle.combatants.sort((a, b) => (b.leader ?? 0) - (a.leader ?? 0));
            worldScreen?.sync();
            return battle.orderVerified;
        },
        debugBattleSetPairRange: (us: 'player' | number | string, them: 'player' | number | string, range: number) => {
            const battle = engine?.world?.battle;
            if (!battle || !Number.isInteger(range) || range < 0) return false;
            const idOf = (v: 'player' | number | string): string =>
                v === 'player' ? 'player' : typeof v === 'number' ? `ai:${v}` : v.startsWith('ai:') ? v : `ai:${v}`;
            const usId = idOf(us), themId = idOf(them);
            let found = false;
            for (const p of battle.pairs) {
                if ((p.us === usId && p.them === themId) || (p.us === themId && p.them === usId)) {
                    p.range = range;
                    found = true;
                }
            }
            if (found) worldScreen?.sync();
            return found;
        },
        debugBattleSetPairSight: (us: 'player' | number | string, them: 'player' | number | string,
            usSpotted: boolean | null, themSpotted: boolean | null) => {
            const battle = engine?.world?.battle;
            if (!battle) return false;
            const idOf = (v: 'player' | number | string): string =>
                v === 'player' ? 'player' : typeof v === 'number' ? `ai:${v}` : v.startsWith('ai:') ? v : `ai:${v}`;
            const usId = idOf(us), themId = idOf(them);
            const pair = battle.pairs.find((p) => p.us === usId && p.them === themId);
            const inverse = battle.pairs.find((p) => p.us === themId && p.them === usId);
            if (!pair || !inverse) return false;
            pair.usSpotted = usSpotted;
            pair.themSpotted = themSpotted;
            inverse.usSpotted = themSpotted;
            inverse.themSpotted = usSpotted;
            worldScreen?.sync();
            return true;
        },
        debugBattleSetRange: (creatureId: number, range: number) => {
            const battle = engine?.world?.battle;
            if (!battle || !Number.isInteger(range) || range < 0) return false;
            let found = false;
            for (const p of battle.pairs) {
                if ((p.us === `ai:${creatureId}` && p.them === 'player') ||
                    (p.us === 'player' && p.them === `ai:${creatureId}`)) {
                    p.range = range;
                    found = true;
                }
            }
            if (found) worldScreen?.sync();
            return found;
        },
        debugCombatSnapshotAudit: (mode: 'commit' | 'preflight-fail' | 'apply-throw' | 'validate-fail', rolls: number[]) => {
            const result = engine?.world?.runCombatTransactionSnapshotAudit(mode, rolls) ?? null;
            worldScreen?.sync();
            return result;
        },
        debugBattleFormula: (kind: 'hit' | 'retreat', input: Parameters<typeof attackHitChance>[0] | Parameters<typeof retreatChance>[0]) =>
            kind === 'hit' ? attackHitChance(input as Parameters<typeof attackHitChance>[0]) : retreatChance(input as Parameters<typeof retreatChance>[0]),
        debugBattleAttackCheck: (input: Parameters<typeof previewAttackCheck>[0]) => previewAttackCheck(input),
        debugBattleTrip: (input: Parameters<typeof previewTripCheck>[0]) => previewTripCheck(input),
        debugCreatureEquipment: (id: number) => {
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            return engine && c ? mapCreatureEquipmentReadOnly(engine.data, c.templateId) : null;
        },
        debugCreatureEquipmentState: (id: number) => {
            const c = engine?.world?.ai.creatures.find((v) => v.id === id);
            return c ? c.equipment : null;
        },
        debugCombatTransactionAIEquipment: (creatureId: number, rolls: number[] = [], options: {
            pairRange?: number | null; fault?: 'apply-throw' | 'validate-fail';
            overrides?: { removeTreasures?: string[]; removeItem?: string; removeMode?: number;
                removeProfile?: number; markTransferMode?: number };
        } = {}) => {
            if (!engine) return null;
            let data = engine.data;
            const ov = options.overrides;
            if (ov) {
                const base = engine.data;
                const cloned = {
                    ...base,
                    items: new Map(base.items),
                    treasures: new Map(base.treasures),
                    chargeProfiles: new Map(base.chargeProfiles),
                    creatures: {
                        ...base.creatures,
                        templates: new Map(base.creatures.templates),
                        attackModes: new Map(base.creatures.attackModes),
                        itemAttackModes: new Map(base.creatures.itemAttackModes),
                    },
                } as typeof base;
                for (const id of ov.removeTreasures ?? []) cloned.treasures.delete(String(id));
                if (ov.removeItem) cloned.items.delete(ov.removeItem);
                if (ov.removeMode != null) cloned.creatures.attackModes.delete(ov.removeMode);
                if (ov.removeProfile != null) cloned.chargeProfiles.delete(ov.removeProfile);
                if (ov.markTransferMode != null) {
                    const mode = cloned.creatures.attackModes.get(ov.markTransferMode);
                    if (mode) cloned.creatures.attackModes.set(ov.markTransferMode, { ...mode, transfer: true });
                }
                data = cloned;
            }
            const world = engine.world;
            if (!world) return null;
            const result = world.runCombatTransactionAIEquipment(creatureId, rolls, {
                pairRange: options.pairRange, fault: options.fault, data,
            });
            worldScreen?.sync();
            return result;
        },
        debugCreatureEquipmentByTemplate: (templateId: number) =>
            engine ? mapCreatureEquipmentReadOnly(engine.data, templateId) : null,
        debugCreatureEquipmentWithOverrides: (templateId: number, overrides: {
            removeTreasures?: string[]; removeItem?: string; removeMode?: number; removeProfile?: number;
        }) => {
            if (!engine) return null;
            const base = engine.data;
            const data = {
                ...base,
                items: new Map(base.items),
                treasures: new Map(base.treasures),
                chargeProfiles: new Map(base.chargeProfiles),
                creatures: {
                    ...base.creatures,
                    templates: new Map(base.creatures.templates),
                    attackModes: new Map(base.creatures.attackModes),
                    itemAttackModes: new Map(base.creatures.itemAttackModes),
                },
            } as typeof base;
            for (const id of overrides.removeTreasures ?? []) data.treasures.delete(String(id));
            if (overrides.removeItem) data.items.delete(overrides.removeItem);
            if (overrides.removeMode != null) data.creatures.attackModes.delete(overrides.removeMode);
            if (overrides.removeProfile != null) data.chargeProfiles.delete(overrides.removeProfile);
            return mapCreatureEquipmentReadOnly(data, templateId);
        },
        debugEquipBestWeapon: (id: number, pairRange?: number | null, assumeAmmoLoaded?: boolean) => {
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            return engine && c ? previewEquipBestWeaponReadOnly(engine.data, c.templateId, { pairRange, assumeAmmoLoaded }) : null;
        },
        debugValidatePlayerAttackMode: (modeId?: number, overrides: {
            removeAttackMode?: number; removeChargeProfile?: number; removeChargeItem?: string;
        } = {}) => {
            if (!engine) return null;
            const base = engine.data;
            const data = {
                ...base,
                items: new Map(base.items),
                chargeProfiles: new Map(base.chargeProfiles),
                creatures: {
                    ...base.creatures,
                    attackModes: new Map(base.creatures.attackModes),
                    itemAttackModes: new Map(base.creatures.itemAttackModes),
                },
            } as typeof base;
            if (overrides.removeAttackMode != null) data.creatures.attackModes.delete(overrides.removeAttackMode);
            if (overrides.removeChargeProfile != null) data.chargeProfiles.delete(overrides.removeChargeProfile);
            if (overrides.removeChargeItem) data.items.delete(overrides.removeChargeItem);
            const modes = playerAttackModes(data, engine.inv);
            const w = engine.world;
            let mode = modeId == null
                ? (w?.currentAttackMode ? modes.find((m) => m.key === w.currentAttackMode?.key) ?? w.currentAttackMode : null)
                : modes.find((m) => m.id === modeId) ?? null;
            if (!mode && modeId != null && overrides.removeAttackMode === modeId) {
                mode = playerAttackModes(base, engine.inv).find((m) => m.id === modeId) ?? null;
            }
            const conditions = new Set([...engine.conditions].filter(([, n]) => n > 0).map(([id]) => id));
            return validatePlayerAttackMode({ data, inv: engine.inv, mode, playerConditions: conditions });
        },
        debugCombatWoundLevel: (modeId: number, multiplier: number, cutRoll: number, bluntRoll: number) => {
            const mode = engine?.data.creatures.attackModes.get(modeId);
            return mode ? sampleWoundLevel(mode, multiplier, cutRoll, bluntRoll) : null;
        },
        debugCreatureVisible: (id: number) => {
            const w = engine?.world;
            const c = w?.ai.creatures.find((v) => v.id === id);
            return w && c ? w.ai.visibleFor(c, w.timeOfDay).map((t) => ({ x: t.col, y: t.row })) : null;
        },
        debugCreatureDetectionFormula: (detection: number, visibility: number, light: number, minLight: number,
            asleep: boolean) => {
            const tile = engine?.world?.currentHex;
            if (!tile) return null;
            return canDetect({ detection, minLight, asleep }, { visibility, light, tile }, engine!.world!.timeOfDay);
        },
        debugCreatureCurrentLight: () => {
            const w = engine?.world;
            return w ? w.currentHex.type.lightLevels[w.timeOfDay] : null;
        },
        debugTimedConditionUpdate: (hours: number) => (engine ? engine.debugTimedConditionUpdateForTest(hours) : null),

        debugWorldSetMovesLeft: (v: number) => { worldScreen?.debugWorldSetMovesLeft(v); return true; },
        debugPlayerRoute: (x: number, y: number) => {
            const w = engine?.world;
            if (!w) return null;
            const tile = w.grid.getTile(x, y);
            return tile ? w.planPlayerRoute(tile) : null;
        },
        debugPlayerNeighbors: () => {
            const w = engine?.world;
            if (!w) return null;
            const cur = w.currentHex;
            return getHexNeighbors(w.grid, { x: cur.col, y: cur.row }).map((tile) => ({
                col: tile.col, row: tile.row, cost: tile.type.terrainCost, passable: tile.type.passable,
            }));
        },
        debugTeleportPlayerForTest: (x: number, y: number, opts?: { updateVisibility?: boolean }) => {
            const ok = engine?.world?.debugTeleportPlayerForTest(x, y, opts) ?? false;
            worldScreen?.sync();
            return ok;
        },
        debugScavengeSetNow: (ms: number | null) => { worldScreen?.debugScavengeSetNow(ms); return true; },
        debugCampOpen: () => { worldScreen?.publicCampOpen(); return true; },
        debugCampClose: () => { worldScreen?.publicCampClose(); return true; },
        debugCampUpdate: () => { engine?.campService.updateCampItems(); worldScreen?.sync(); return true; },
        debugCampSwitch: (uid: number) => { const r = engine?.campService.switchCampFromAvail(undefined, uid) ?? null; worldScreen?.sync(); return r; },
        debugCampDiscover: (defId: string) => {
            if (!engine || !engine.world) return null;
            const before = engine.campService.campCountOnHex(engine.world.currentHex.index);
            const r = engine.debugSpawnFullItemForTest(defId, false);
            const uid = r[0];
            if (uid == null) return null;
            const added = engine.campService.tryPlaceFoundCamp(uid);
            worldScreen?.sync();
            return { uid, added, before, after: engine.campService.campCountOnHex(engine.world.currentHex.index) };
        },
        debugCampRemoveByDef: (defId: string) => {
            const ok = engine?.campService.removeCampByDefId(defId) ?? false;
            worldScreen?.sync();
            return ok;
        },
        debugCampToggleMarkerAt: (col: number, row: number) => {
            if (!engine) return false;
            const t = engine.world?.grid.getTile(col, row);
            if (!t) return false;
            const markers = engine.inv.campMarkers;
            if (markers.has(t.index)) markers.delete(t.index); else markers.add(t.index);
            if (engine.world) engine.world.mapVersion += 1;
            worldScreen?.sync();
            return markers.has(t.index);
        },
        debugPlayerSleep: (inCampPanel = false) => {
            const w = engine?.world;
            if (!w) return null;
            const res = w.playerSleep(inCampPanel);
            if (res.openedCamp) worldScreen?.publicCampOpen();
            else worldScreen?.closePanelsForTransition();
            worldScreen?.sync();
            return res;
        },
        debugPlayerRest: (inCampPanel = false) => {
            const w = engine?.world;
            if (!w) return null;
            const res = w.playerRest(inCampPanel);
            if (res.openedCamp) worldScreen?.publicCampOpen();
            else worldScreen?.closePanelsForTransition();
            worldScreen?.sync();
            return res;
        },
        debugTryWake: () => { const r = engine?.world?.tryManualWake() ?? null; worldScreen?.sync(); return r; },
        debugSetSleepQuality: (v: number | null) => { engine?.world?.setSleepQualityOverride(v); worldScreen?.sync(); return true; },
        debugSetAsleepForTest: (v: boolean) => { const r = engine?.world?.setAsleep(v) ?? null; worldScreen?.sync(); return r; },
        debugSetRestingForTest: (v: boolean) => { engine?.world?.setResting(v); worldScreen?.sync(); return true; },
        debugSingleAutoTurnStep: () => {
            const w = engine?.world;
            if (!w) return null;
            const r = w.stepAutoTurnOnce(Math.random);
            worldScreen?.sync();
            return { ...r, asleep: w.asleep, resting: w.resting, hoursSlept: w.hoursSlept, sleepDebt: w.sleepDebt, date: { ...engine!.date } };
        },
        debugStepAutoTurnWithRolls: (rolls: number[]) => {
            const w = engine?.world;
            if (!w) return null;
            const q = [...rolls];
            const r = w.stepAutoTurnOnce(() => (q.length > 0 ? q.shift()! : 0.5));
            worldScreen?.sync();
            return { ...r, asleep: w.asleep, resting: w.resting, hoursSlept: w.hoursSlept, sleepDebt: w.sleepDebt, foodDebt: w.foodDebt, waterDebt: w.waterDebt, coreTemp: w.coreTemp, sleepQualityUsed: w.lastSleepQualityUsed, ap: w.movesLeft, activeConditions: [...engine!.conditions.keys()], date: { ...engine!.date } };
        },
        debugProbeEndTurnWithWeather: (hours: number, temp: number, bPrecip: boolean) => {
            const w = engine?.world;
            if (!w) return null;
            const wx = { ...(w.weather ?? {}), fTemp: temp, bPrecip } as NonNullable<typeof w.weather>;
            w.playerEndTurnForProbe(hours, wx, Math.random);
            worldScreen?.sync();
            return { resting: w.resting, asleep: w.asleep, sleepDebt: w.sleepDebt, foodDebt: w.foodDebt, waterDebt: w.waterDebt, coreTemp: w.coreTemp, hoursSlept: w.hoursSlept };
        },
        debugSetVitalsForTest: (patch: { sleepDebt?: number; foodDebt?: number; waterDebt?: number; coreTemp?: number; blood?: number; immune?: number; pain?: number }) => {
            if (!engine) return false;
            if (patch.sleepDebt != null) engine.vitals.sleepDebt = patch.sleepDebt;
            if (patch.foodDebt != null) engine.vitals.foodDebt = patch.foodDebt;
            if (patch.waterDebt != null) engine.vitals.waterDebt = patch.waterDebt;
            if (patch.coreTemp != null) engine.vitals.coreTemp = patch.coreTemp;
            if (patch.blood != null) engine.vitals.blood = patch.blood;
            if (patch.immune != null) engine.vitals.immune = patch.immune;
            if (patch.pain != null) engine.vitals.pain = patch.pain;
            engine.world?.onExternalConditionsChanged();
            engine.world?.updateStatus();
            worldScreen?.sync();
            return true;
        },
        worldCore: {
            visibleFromSample: (
                sample: Record<string, [number, number, string]>,
                center: { x: number; y: number },
                visionRange: number,
                minLight: number,
                timeOfDay: number,
            ) => visibleFromReferenceSample(sample, center, visionRange, minLight, timeOfDay),
            hexDistance,
            getTimeOfDayHour,
        },
    };

    canvas.dataset.phase = 'loading';
    canvas.dataset.progress = '0';

    dh.initialize();

    if (fastLoad) {
        const pump = (): void => {
            if (phase !== 'loading') return;
            try {
                dh.tick(true);
            } catch (err) {
                setPhase('error');
                errorText = err instanceof Error ? err.stack || err.message : String(err);
                console.error(err);
                return;
            }
            setTimeout(pump, 0);
        };
        setTimeout(pump, 0);
    }

    app.ticker.add(() => {
        const now = performance.now();
        const dt = Math.min(100, now - last);
        last = now;
        try {
            dh.tick(fastLoad);
            if (phase === 'loading') {
                preloader.update(dh.percent, dh.debugTail, dh.debugCounter);
                lastScreen = { ...preloader.describe(), percent: dh.percent };
                canvas.dataset.progress = String(Math.floor(dh.percent * 100));
                canvas.dataset.debugTail = dh.debugTail;
                if (dh.bLoadingComplete) {
                    app.stage.removeChild(preloader.root);
                    preloader.root.destroy({ children: true });
                    releasePreloaderResources();
                    menu = new Menu(canvas, dh, { onPlay: startNewGame });
                    app.stage.addChild(menu.root);
                    canvas.dataset.progress = '100';
                    setPhase('menu');
                }
            } else if (phase === 'menu' && menu) {
                menu.tick(dt);
                canvas.dataset.mode = menu.modeName;
                canvas.dataset.message = menu.currentMessage;
            } else if (phase === 'newgame' && newGame) {
                const info = newGame.snapshot();
                canvas.dataset.screen = 'skill-selection';
                canvas.dataset.message = String(info.message ?? '');
                canvas.dataset.used = String(info.used ?? '');
                canvas.dataset.left = String(info.left ?? '');
            } else if (phase === 'encounter' && encounter) {
                const info = encounter.snapshot();
                canvas.dataset.screen = 'encounter';
                canvas.dataset.event = String(info.encounterId ?? '');
                canvas.dataset.target = String((info.resolved as { targetId?: number })?.targetId ?? '');
            } else if (phase === 'world' && worldScreen) {
                if (engine?.gameOver?.active) {
                    openGameOver();
                    return;
                }
                worldScreen.sync();
                maybeOpenWorldEncounter();
                const info = worldScreen.snapshot() as {
                    player?: { hex?: { x: number; y: number }; ap?: { left: number; total: number } };
                    state?: { visited?: number[] };
                    blocked?: unknown;
                };
                canvas.dataset.screen = 'world';
                canvas.dataset.event = '1';
                canvas.dataset.hex = info.player?.hex ? `${info.player.hex.x},${info.player.hex.y}` : '';
                canvas.dataset.ap = info.player?.ap ? `${info.player.ap.left.toFixed(2)}/${info.player.ap.total}` : '';
                canvas.dataset.blocked = info.blocked ? '1' : '0';
                canvas.dataset.visited = (info.state?.visited ?? []).join(',');
            }
        } catch (err) {
            setPhase('error');
            errorText = err instanceof Error ? err.stack || err.message : String(err);
            console.error(err);
        }
    });
    app.start();
}

boot().catch((err) => {
    console.error(err);
    const canvas = document.getElementById('game') as HTMLCanvasElement | null;
    if (canvas) canvas.dataset.phase = 'error';
    (window as unknown as { __neoPortBootError?: string }).__neoPortBootError =
        err instanceof Error ? err.stack || err.message : String(err);
});
