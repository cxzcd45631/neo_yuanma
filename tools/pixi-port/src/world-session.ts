import {
    CAM_MSG_MINHEIGHT,
    COLORS,
    COND_BLUR,
    COND_HIDDEN,
    COND_HIDDEN_MOVING,
    COND_OVERWEIGHT,
    COND_RESTOCK,
    COND_RUN,
    END_TURN_MSG,
    HOURS_PER_TURN,
    HUNGER_STATES,
    RESTED_STATES,
    SCREEN_H,
    SCREEN_W,
    THIRST_STATES,
    TILE_H,
    TILE_W,
    WeatherSim,
    WorldGrid,
    canSeeHex,
    computePlayerStats,
    conditionsSatisfiedBy,
    findHexRoute,
    getHexUnderPoint,
    getHexRing,
    getTimeOfDayHour,
    getVisibleHexes,
    hexDistance,
    isStatModifierField,
    loadHexMap,
    randomizeTerrainDef,
    textHeight,
    timeOfDayString,
    type DateParts,
    type HexRouteStep,
    type HexTile,
    type PlayerGameOverState,
    type PlayerGameStats,
    type PlayerStats,
    type SaveDeleteResult,
    type WeatherState,
    type WorldHost,
    type WorldMessage,
} from './world-core';
import { generateTreasure, type GameData, type TriggerRow } from './game-data';
import {
    DM_REWARD_PENALTY_MS,
    hexDmcCoefficient,
    refreshScavengePool,
    resolveNormalResponseRule,
    type RefreshPoolState,
} from './scavenge';
import { generateTreasureLoot, resolveSavedItemDef } from './loot';
import type { LootRollTrace } from './rng';
import { CAPACITY_PIXEL, INV_SLOT_ORDER, SLOT_DEFS, GROUND_SLOT, itemDescriptionMatchesState, type ItemInstance, type PlainInventoryState } from './inventory';
import { WOUND_SLOT_IDS, type WoundRuntime } from './wounds';
import { CreatureWorld, canDetect, conditionCountMap, makeArrayRng, makeRngView, makeRollRng, makeTurnRng, type AIBlock, type MapCreature, type RollInput, type TurnRng } from './creature-world';
import { playerAttackModes, previewCombat, validatePlayerAttackMode, sampleWoundLevel, type CombatPreview, type PlayerAttackMode } from './combat-preflight';
import { makeBattle, previewBattleMoves, previewAttackCheck, previewTripCheck, checkBattleMoveAvailability,
    battleOptionRanges, battleAddCreature, battleRemoveCreature, battleProcessAddQueue, battleProcessRemoveQueue,
    battleFactionCounts, battleNumberCombatants, battleNumberOpponents,
    effectiveRange, attackHitChance, retreatChance, isSupportedPlayerMove, isSupportedAIMove,
    isSupportedMovementMove, SUPPORTED_PLAYER_MOVE_IDS, type AttackCheckPreview, type BattleActor,
    type BattleOptionRanges, type BattleState, type BattleMoveDef, type MoveFilter, type TripCheckPreview,
    type BattlePair } from './battle-runtime';
import { evaluateBattleMoveSuccess, type BattleCheckResult } from './combat-check';
import { AIWoundContext, addAICondition, isAIWoundState, processAITimedConditions, removeAICondition, setAIAsleep, updateAIStatus, validateAITimedConditions, type AIWoundState } from './ai-wounds';
import { aiEncounterPreconditionsOk, aiTriggeredEncounterIssue, isAIExclusiveEncounter } from './ai-encounters';
import { checkModeChargeSupply, checkSettledBlankEquipment, degradeItemUse, dischargeModeCharges, pairConditionMechanic, type ChargeDischargeResult, type DegradeRecord } from './combat-attack';
import { mapCreatureEquipmentReadOnly } from './creature-equipment';
import { AI_INV_CATEGORY_ORDER, AI_WOUND_SLOT_ORDER, aiEquipmentModeChargesLeft, instantiateAIEquipment, restoreAIInventory, runEquipBestWeaponAI, splitDroppedAIInventory, validateAIEquipmentTemplate, validateAIInventoryPlain, type AIAttackModeState, type AIEquipmentIssue, type AIEquipmentState } from './ai-equipment';
import { selectAIMove, validateAISelectionContext, type AISelectionDraw, type AISelectionOverrides, type AISelectionResult } from './ai-battle';
import type { AttackModeDef } from './creature-data';
import { FIELDS_ABSENT_ON_CREATURE, SUPPORTED_CREATURE_IMMEDIATE_FIELDS } from './medical';
import { runCombatTransaction, type CombatTransactionRecord } from './combat-transaction';
import { isProductionRng, markProductionRng } from './rng-production';
import { CURRENT_PORT_SAVE_VERSION, migratePortSaveObject, pickKnownMap, pickKnownSnapshot, type PreservedSaveFields, type SaveMigrationMeta, type SaveMigrationReport } from './save-migration';

export type RestockShopsResult = {
    ok: boolean;
    rolledBack: boolean;
    reason?: string;
    shops: { id: number; x: number; y: number; buys: boolean; treasureId: number; barterTile: number;
        cleared: number; spawned: number; placed: number; unplaced: number }[];
    unsupported: string[];
};

export type MoveResult = {
    result: 'moved' | 'rejected' | 'ignored' | 'show-items' | 'blocked';
    reason?: string;
    message?: string;
    from: { x: number; y: number };
    to: { x: number; y: number };
    cost?: number;
    distance?: number;
};

export type MoveRouteStep = HexRouteStep;

export type AutoWalkResult = {
    result: 'moved' | 'interrupted' | 'rejected' | 'ignored' | 'show-items' | 'blocked';
    reason?: string;
    message?: string;
    from: { x: number; y: number };
    target: { x: number; y: number };
    final: { x: number; y: number };
    planned: MoveRouteStep[];
    completed: MoveRouteStep[];
    plannedCost: number;
    totalCost: number;
    steps: number;
};

export type EncounterCheckOutcome = {
    contactFailure: boolean;
    reason?: string;
    creatureId?: number;
    templateId?: number;
    encounterId?: number;
};

export type HexInfoState = { text: string; x: number; y: number; width: number; forHex: { x: number; y: number } | null };

export type BarInfo = { label: string; fill: number; width: number; color: number; arrow: 'green' | 'red' | 'none' };

export type TileScavengeState = { bScavenged: boolean; lastUpdateHour: number | null; siteUids: number[] };

export type TriggerScreeningChecks = {
    hex: boolean | null;
    date: boolean | null;
    location: boolean | null;
    chance: boolean | null;
    preconditions: boolean | null;
};

export type TriggerScreeningEntry = {
    triggerId: number;
    name: string;
    encounterId: number;
    unique: boolean;
    locBased: boolean;
    dateBased: boolean;
    hexBased: boolean;
    aiPassable: boolean;
    area: { x: number; y: number; radius: number };
    hexTypes: number[] | null;
    dateMin: string | null;
    dateMax: string | null;
    chance: number;
    checks: TriggerScreeningChecks;
    roll: number | null;
    triggered: boolean;
    queued: boolean;
    uniqueConsumed: boolean;
    reason: string;
};

export type TriggerScreeningAudit = {
    hex: { col: number; row: number; code: number; hexTypeId: number; name: string };
    date: { year: number; month: number; day: number; hour: number; jsMonth: number; dateCheckHour: number };
    remainingTriggerIds: number[];
    entries: TriggerScreeningEntry[];
    triggeredEncounterIds: number[];
    nullEncounterTriggerIds: number[];
    uniqueMatchedTriggerIds: number[];
};

export type EncounterQueueSnapshot = {
    pendingWorldEncounter: {
        encounterIds: number[]; triggerIds: number[]; triggerNames: string[]; name: string; currentId: number;
    } | null;
    pendingEncounters: number[];
    combatEncounterQueue: number[];
    blocked: unknown | null;
    remainingTriggerIds: number[];
    consumedTriggers: number[];
};

export type EncounterQueueKindAudit = {
    encounterId: number;
    kind: string;
    supported: boolean;
    issue: string | null;
};

export type EncounterQueueRollbackAudit = {
    restoredRemainingTriggerIds: number[];
    restoredConsumedTriggers: number[];
    uniqueForbiddenRemoved: boolean;
    screeningRollsConsumed: number;
    reason: string;
};

export type EncounterQueueAudit = {
    outcome: 'queued' | 'blocked' | 'empty' | 'skipped';
    reason: string | null;
    triggerIds: number[];
    encounterIds: number[];
    uniqueMatchedTriggerIds: number[];
    uniqueConsumedTriggerIds: number[];
    queueKinds: EncounterQueueKindAudit[];
    before: EncounterQueueSnapshot;
    after: EncounterQueueSnapshot;
    rollback: EncounterQueueRollbackAudit | null;
    tension: { checked: boolean; elapsedMs: number | null; created: boolean };
};

// Full mutable world snapshot used by combat transaction rollback. It covers
// every state category combat settlement may touch: date/time, player AP and
// sleep/rest flags, conditions/vitals, full nested inventory, player wounds,
// map AI creatures (including future wound/vitals placeholders), battle model
// and battle bookkeeping, blocked encounters and trigger consumption.
export type CombatWorldSnapshot = {
    date: DateParts;
    lastTensionMs: number;
    turns: number; movesLeft: number; reserveRemaining: number;
    asleep: boolean; hoursSlept: number; lastSleepQualityUsed: number;
    resting: boolean; detectionLevel: number; floatyText: string; lastRestStopReason: string;
    autoTurnsAdvanced: number; sleepQualityOverride: number | null;
    sleepQualityManual: { value: number; baseSum: number } | null;
    weather: WeatherState | null; weatherLast: WeatherState | null;
    timeOfDay: number; sheetIndex: number; prevTimeOfDay: number;
    conditions: [number, number][]; conditionStartMs: [number, number][]; vitals: WorldHost['vitals'];
    crippled: number[]; immunities: number[];
    visited: number[]; visits: unknown[]; transitions: unknown[]; leftFacility: boolean;
    randTriggerAreas: { id: number; name: string; x: number; y: number }[];
    vitalsBase: { blood: number; immune: number; pain: number } | undefined;
    alive: boolean; deathReason: string; startDate: DateParts;
    gameStats: PlayerGameStats | null; gameOver: PlayerGameOverState | null;
    morale: number; money: number; revealedHexes: string[]; mapLabels: [string, string][];
    teleportTrail: { x: number; y: number }[];
    inv: ReturnType<WorldHost['inv']['captureState']>;
    wounds: ReturnType<WorldHost['wounds']['captureState']>;
    woundAudit?: ReturnType<WorldHost['wounds']['captureAuditState']>;
    ai: ReturnType<CreatureWorld['captureState']>;
    battle: BattleState | null;
    battleEntry: WorldSession['battleEntry'];
    battleLastAttempt: WorldSession['battleLastAttempt'];
    battleLastCheck: WorldSession['battleLastCheck'];
    battleLastExchange: WorldSession['battleLastExchange'];
    battleLastAIAttack: WorldSession['battleLastAIAttack'];
    battleLastMovement: WorldSession['battleLastMovement'];
    battleLastExit: WorldSession['battleLastExit'];
    battleLastOrderAudit: WorldSession['battleLastOrderAudit'];
    battleLastDeathAudit: WorldSession['battleLastDeathAudit'];
    battleLastAIDeath: WorldSession['battleLastAIDeath'];
    battleLastPlayerDeath: WorldSession['battleLastPlayerDeath'];
    battleLastAISelection: WorldSession['battleLastAISelection'];
    battleLastExchangeOrder: WorldSession['battleLastExchangeOrder'];
    battleLastResponse: WorldSession['battleLastResponse'];
    battleLastQueue: WorldSession['battleLastQueue'];
    hostileBattleQueueAudit: WorldSession['hostileBattleQueueAudit'];
    battleRoundLog: WorldSession['battleRoundLog'];
    combatEncounterQueue: number[];
    playerFactionRep: [number, number][];
    blocked: WorldSession['blocked']; pendingEncounters: number[];
    pendingWorldEncounter: WorldSession['pendingWorldEncounter'];
    remainingTriggers: TriggerRow[]; consumedTriggers: number[];
    attackModeKey: string | null; knownAttackModeKeys: string[];
    currentHex: { x: number; y: number }; mapVersion: number; lastMove: MoveResult | null;
    visibleTiles: { x: number; y: number }[];
    exploredTiles: { index: number; exploredState: number; visited: boolean }[];
    tileScavenge: [string, TileScavengeState][];
    scavTutorialSeen?: boolean;
    playerLeader: number;
    skills: string[]; traits: string[]; knownRecipeIds: number[]; startHex: { x: number; y: number };
    camera: { sprX: number; sprY: number; scrollX: number; scrollY: number };
    tileScents: { index: number; scent: number; scentOwner: string | null }[];
    pointerConditions: {
        hungerCond: number; thirstCond: number; restCond: number; loadCond: number; tempCond: number;
        bloodCond: number; painCond: number; infectionCond: number; moralityCond: number;
    };
    engineUnsupported?: string[];
    unsupportedWorld?: string[];
};

export type PortSaveMapState = {
    name: string;
    width: number;
    height: number;
    codes: number[];
};
export type PortSaveGame = {
    portSaveVersion: 2;
    savedAt: DateParts;
    meta: {
        playerName: string;
        skills: string[];
        traits: string[];
        knownRecipeIds: number[];
        startHex: { x: number; y: number };
    };
    map: PortSaveMapState;
    snapshot: Record<string, unknown>;
    messages: WorldMessage[];
    unsupportedWorld: string[];
    migration: SaveMigrationMeta;
};

export type PortSaveWrite = {
    key: 'nsSGv1';
    raw: string;
    bytes: number;
    payload: PortSaveGame;
};

export type PortSaveLoad = {
    key: 'nsSGv1';
    raw: string;
    bytes: number;
    payload: PortSaveGame;
    migration: SaveMigrationReport;
    restored: { date: DateParts; turns: number; movesLeft: number; battlePresent: boolean };
};

export type BattleLastCheck = {
    actorId: string; targetId: string; moveId: string;
    success: boolean; branch: string; chanceType: [number, number, number];
    chance: number | null; rolls: number[]; draws: number;
    attackType: number | null; modifier: number; targetAsleep: boolean; usSpotted: boolean | null;
    formula: BattleCheckResult['formula'];
    fatigue: number; fatigueModifier: number; fatigueApplied: number;
    sleepDebtBefore: number; sleepDebtAfter: number;
    pairRange: number; effectiveRange: number;
    actorModeId: number | null; actorModeItemUid: number | null;
};

export type CombatWoundValueSnapshot = {
    cut: number; blunt: number; bleed: number; infection: number; pain: number;
    staunched: boolean; splinted: boolean; healed: boolean;
    cutArmor: number; bluntArmor: number; conditions: number[];
};

export type CombatWoundChange = {
    slotId: number; slotName: string;
    before: CombatWoundValueSnapshot; after: CombatWoundValueSnapshot;
};

export type CombatConditionApplication = {
    id: number; rawId: number; chanceType: number; chance: number | null; roll: number | null;
    success: boolean; applied: boolean; effect: string; added: number[]; removed: number[];
    targetId: string; woundEffects: CombatWoundChange[];
};

export type CombatAttackerConditionApplication = {
    id: number; rawId: number; chance: number; roll: number; success: boolean; applied: boolean;
    effect: string; added: number[]; removed: number[];
    targetId: string; woundEffects: CombatWoundChange[];
};

export type BattleLastExchange = {
    actorId: string; targetId: string; moveId: string;
    modeId: number; modeType: number; modeItemUid: number | null;
    success: boolean; branch: string; chanceType: [number, number, number]; chance: number | null;
    checkRolls: number[]; rolls: number[]; draws: number;
    formula: BattleCheckResult['formula'];
    forceAwake: {
        chance: number; roll: number; wasAsleep: boolean; clearedAsleep: boolean;
        removedCondition18: boolean; movesLeftBefore: number; movesLeftAfter: number;
        sleepDebtBefore: number; sleepDebtAfter: number;
    } | null;
    targetAsleepBefore: boolean; targetAsleepAfter: boolean;
    pairUsSpottedBefore: boolean | null; pairUsSpottedAfter: boolean | null;
    usConditionsDeferred: [number, number, number][];
    themConditionsDeferred: [number, number, number][];
    attackerConditionsDeferred: [number, number][];
    usConditionsApplied: CombatConditionApplication[];
    themConditionsApplied: CombatConditionApplication[];
    attackerConditionsApplied: CombatAttackerConditionApplication[];
    pairConditions: { id: number; effect: string; applied: boolean; detail?: unknown }[];
    attack: {
        oldUsSpotted: boolean; spottedRoll: number | null; newUsSpotted: boolean;
        cutRoll: number; bluntRoll: number; levelBeforeMultiplier: { cut: number; blunt: number };
        multiplier: number; multiplierReason: string;
        wakeForceAwake: BattleLastExchange['forceAwake'];
        wound: { slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
            infection: number; pain: number; healed: boolean; conditions: number[] } | null;
    } | null;
    discharge: {
        weaponItemUid: number | null; weaponDurabilityBefore: number | null;
        weaponDurabilityAfter: number | null; degradeCalls: number;
        degradeRecords: DegradeRecord[]; extraDegrade: boolean;
        chargesRemoved: { uid: number; defId: string }[];
        chargeProfiles: ChargeDischargeResult['profiles'];
    } | null;
    fatigue: { base: number; modifier: number; applied: number; sleepDebtBefore: number; sleepDebtAfter: number };
    postCheck: {
        usSpottedBefore: boolean | null; recomputed: boolean; usSpottedAfter: boolean | null;
        flatRoll: number | null; wakeForceAwake: BattleLastExchange['forceAwake'];
    };
    finalTarget: { conditions: number[]; asleep: boolean; vitals: MapCreature['vitals'];
        woundsVersion: number | null; fatalConditions: number[] };
    unsupported: string[];
    messages: { text: string; color?: number }[];
};

export type BattleAIAttackHit = {
    oldUsSpotted: boolean; spottedRoll: number | null; newUsSpotted: boolean;
    cutRoll: number; bluntRoll: number; levelBeforeMultiplier: { cut: number; blunt: number };
    multiplier: number; multiplierReason: string;
    wakeForceAwake: BattleLastAIAttack['forceAwake'];
    wound: { slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
        infection: number; pain: number; healed: boolean; conditions: number[] } | null;
    woundChanges: CombatWoundChange[];
};

export type BattleLastAIAttack = {
    actorId: string; targetId: 'player'; moveId: string; creatureId: number;
    modeId: number; modeType: number; modeRange: number; modeSource: 'base' | 'item'; modeItemUid: number | null;
    success: boolean; branch: string; chanceType: [number, number, number]; chance: number | null;
    checkRolls: number[]; rolls: number[]; draws: number;
    formula: BattleCheckResult['formula'];
    forceAwake: {
        chance: number; roll: number; wasAsleep: boolean; clearedAsleep: boolean;
        removedCondition18: boolean; movesLeftBefore: number; movesLeftAfter: number;
        sleepDebtBefore: number; sleepDebtAfter: number;
    } | null;
    targetAsleepBefore: boolean; targetAsleepAfter: boolean;
    pairUsSpottedBefore: boolean | null; pairUsSpottedAfter: boolean | null;
    usConditionsDeferred: [number, number, number][];
    themConditionsDeferred: [number, number, number][];
    attackerConditionsDeferred: [number, number][];
    usConditionsApplied: CombatConditionApplication[];
    themConditionsApplied: CombatConditionApplication[];
    attackerConditionsApplied: CombatAttackerConditionApplication[];
    pairConditions: { id: number; effect: string; applied: boolean; detail?: unknown }[];
    attack: BattleAIAttackHit | null;
    attacks?: BattleAIAttackHit[];
    discharge: BattleLastExchange['discharge'];
    fatigue: { base: number; modifier: number; applied: number; sleepDebtBefore: number; sleepDebtAfter: number };
    postCheck: {
        usSpottedBefore: boolean | null; recomputed: boolean; usSpottedAfter: boolean | null;
        flatRoll: number | null; wakeForceAwake: BattleLastAIAttack['forceAwake'];
    };
    finalTarget: { conditions: number[]; vitals: WorldHost['vitals']; woundsCount: number; fatalConditions: number[] };
    unsupported: string[];
    messages: { text: string; color?: number }[];
};

export type BattleOrderAudit = {
    playerMoveId: string; aiMoveId: string; playerOrder: number; aiOrder: number;
    playerLeader: number | null; aiLeader: number | null;
    orderVerified: boolean; leaderVerified: boolean; aiSelectionAssumed: true;
    sorted: { actorId: string; moveId: string; order: number; tie: boolean }[];
    tie: boolean; tieActors: string[]; nextActor: string | null;
    exchangeAllowed: boolean; blockers: string[]; originalCombatantOrder: string[];
    multi?: boolean;
    aiOrders?: { actorId: string; moveId: string; order: number; leader: number | null }[];
    readOnly: true;
};

export type BattleExchangeAction = {
    actorId: string; moveId: string; order: number; orderIndex: number;
    kind: 'battle-movement' | 'battle-attack' | 'battle-ai-attack' | 'battle-exit';
    status: CombatTransactionRecord['status']; reason: string;
    rngDraws: number; rngCursor: number;
    movement: BattleLastMovement | null; exchange: BattleLastExchange | null;
    aiAttack: BattleLastAIAttack | null; exit: BattleLastExit | null;
    aiDeath?: BattleAIDeathSettlement | null; playerDeath?: BattlePlayerDeathSettlement | null;
    messages: { text: string; color?: number }[];
};
export type BattleExchangeSkipped = {
    actorId: string; moveId: string | null; order: number; orderIndex: number; reason: string;
    noAction?: boolean; conditions?: number[];
};
export type BattleExchangeResult = {
    playerMoveId: string; playerOrder: number; aiMoveId: string | null; aiOrder: number;
    firstActorId: string; secondActorId: string;
    leader: { player: number | null; ai: number | null; verified: boolean };
    aiSelection: AISelectionResult;
    actions: BattleExchangeAction[];
    skipped?: BattleExchangeSkipped[];
    orderTie?: { actors: string[]; resolvedBy: 'combatant-order'; order: string[] };
    removalQueue: { battleClosed: boolean; combatantsAfter: string[]; exitTriggered: boolean };
    rolls: number[]; draws: number;
    time: { dateBefore: DateParts; dateAfter: DateParts; turnsBefore: number; turnsAfter: number;
        movesLeftBefore: number; movesLeftAfter: number; roundsBefore: number | null; roundsAfter: number | null };
    unsupported: string[];
};
export type BattleEncounterRef = { id: number; type: number; name: string };
export type BattleEndDmTurnSummary = {
    hours: number; dateBefore: DateParts; dateAfter: DateParts;
    turnsBefore: number; turnsAfter: number;
    playerSleepDebtBefore: number; playerSleepDebtAfter: number;
    aiConditionUpdate: { removed: number[]; added: number[]; draws: number } | null;
    aiWounds: { bloodLoss: number; immuneLoss: number; healed: number[] } | null;
    roundsBefore: number | null; roundsAfter: number | null; rolls: number[];
    playerDeath?: BattlePlayerDeathSettlement | null;
    aiDeath?: BattleAIDeathSettlement | null;
};
export type BattleLastResponse = {
    moveId: string; encounter: BattleEncounterRef; appendedEncounterId: number;
    encounterApplied: BattleEncounterRef | null; combatEncounterQueueAfter: number[];
    exchange: BattleExchangeResult; endDmTurn: BattleEndDmTurnSummary;
    rolls: number[]; draws: number; exchangeDraws: number; endTurnDraws: number;
    battleClosed: boolean; playerDied?: boolean; messages: { text: string; color?: number }[]; unsupported: string[];
};
export type BattleRoundLogEntry = {
    round: number; moveId: string; at: DateParts;
    firstActorId: string; secondActorId: string; aiMoveId: string | null;
    exchangeDraws: number; endTurnDraws: number; draws: number;
    dateBefore: DateParts; dateAfter: DateParts;
    turnsBefore: number; turnsAfter: number;
    roundsBefore: number | null; roundsAfter: number | null;
    playerWounds: number; aiWounds: number;
    encounterId: number; battleClosed: boolean;
    messages: { text: string; color?: number }[]; unsupported: string[];
};

export type BattleMovementPairCondition = {
    id: number; chanceType: number; chance: number | null; roll: number | null;
    success: boolean; applied: boolean;
    effect: 'approach' | 'retreat' | 'change-range-all' | 'trip' | 'faction-rep' | 'none';
    rangeBefore: number; rangeAfter: number;
    allRangesBefore: number[]; allRangesAfter: number[];
    detail?: unknown;
};

export type BattleLastMovement = {
    actorId: string; targetId: string; moveId: string; creatureId: number | null;
    groups: string[]; success: boolean; branch: string;
    chanceType: [number, number, number]; chance: number | null;
    checkRolls: number[]; rolls: number[]; draws: number;
    opponentMoveId: string | null; opponentMoveAssumed: boolean; opponentEngages: boolean;
    pairConditions: BattleMovementPairCondition[];
    usConditionsDeferred: [number, number, number][];
    themConditionsDeferred: [number, number, number][];
    usConditionsApplied: CombatConditionApplication[];
    themConditionsApplied: CombatConditionApplication[];
    usFailConditionsDeferred: [number, number, number][];
    themFailConditionsDeferred: [number, number, number][];
    fatigue: { base: number; modifier: number; applied: number; sleepDebtBefore: number; sleepDebtAfter: number };
    rangeBefore: number; rangeAfter: number;
    pairRangesBefore: number[]; pairRangesAfter: number[];
    removedCondition137: string[];
    exitBattle?: {
        actorIds: string[];
        actions: { actorId: string; teleportedTo: { x: number; y: number } | null;
            removedPostCombat: number[]; removed506: boolean }[];
        battleClosed: boolean;
        landingEncounter?: {
            contactFailure: boolean;
            battleCreated: boolean;
            encounterId: number;
            blockedKind: string | null;
            battleActorIds: string[];
        } | null;
    } | null;
    messages: { text: string; color?: number }[];
    unsupported: string[];
};

export type BattleExitConditionEffect = {
    id: number; applied: boolean; effect: string; added: number[]; removed: number[];
};

export type BattleExitAction = {
    actorId: string; exitBattleValue: number; removed: boolean;
    condition376Added: boolean; removedPostCombat: number[]; removed506: boolean; teleported: boolean;
};

export type BattleLastExit = {
    actorId: string; targetId: string; moveId: string; success: boolean; branch: string;
    chanceType: [number, number, number]; chance: number | null;
    checkRolls: number[]; rolls: number[]; draws: number;
    usConditionsApplied: BattleExitConditionEffect[];
    themConditionsApplied: BattleExitConditionEffect[];
    pairConditionsDeferred: [number, number, number][];
    pairConditionsApplied: { id: number; effect: string; applied: boolean; detail?: unknown }[];
    exitTriggered: boolean; exitReason: string;
    combatantsBefore: string[]; combatantsAfter: string[];
    exitActions: BattleExitAction[];
    battleClosed: boolean;
    conditionsAfter: { player: number[]; ai: number[] };
    messages: { text: string; color?: number }[];
    unsupported: string[];
};

export type BattleQueueResult = {
    kind: 'add' | 'remove';
    actorId: string; creatureId: number | null;
    tile: { x: number; y: number };
    queued: string[];
    queueBefore: string[]; queueAfter: string[];
    combatantsBefore: string[]; combatantsAfter: string[];
    closedRemaining: string[];
    pairsBefore: number; pairsAfter: number;
    pairRangesAdded: { us: string; them: string; range: number }[];
    pairsRemoved: { us: string; them: string }[];
    factionCountsBefore: Record<number, number>; factionCountsAfter: Record<number, number>;
    orderVerifiedBefore: boolean; orderVerifiedAfter: boolean;
    battleClosed: boolean;
    rolls: number[]; draws: number;
    messages: { text: string; color?: number }[];
};

export type HostileBattleQueueEntry = {
    tile: { x: number; y: number; index: number };
    combatants: string[];
    factions: number[];
    activeFactions: number[];
    reason: string;
};

export type HostileBattleQueueAudit = {
    entries: HostileBattleQueueEntry[];
    count: number;
};

export type CombatDeathSubjectAudit = {
    subject: 'player' | 'ai';
    id: string; creatureId: number | null; templateId: number | null;
    aliveFlag: boolean | null;
    conditions: number[];
    fatalConditions: number[];
    fatalConditionNames: string[];
    blood: number;
    bloodNonPositive: boolean;
    woundSlots: number;
    wouldDie: boolean;
    triggers: string[];
    settlementBlocked: true;
    unresolvedSteps: string[];
};

export type CombatDeathStepAudit = {
    id: string;
    as3: string;
    method: string;
    requiredForMinimalDeath: boolean;
    implemented: false;
    status: 'unresolved';
    blocker: string;
    rollback: 'full-world-snapshot';
    detail: string;
    state: Record<string, unknown>;
};

export type CombatDeathBlockerSnapshot = {
    id: string;
    active: boolean;
    status: 'disabled' | 'unresolved' | 'resolved';
    detail: string;
    snapshot: Record<string, unknown>;
};

export type CombatDeathStateSnapshot = {
    battle: {
        present: boolean;
        tile: { x: number; y: number; code: number };
        combatantIds: string[];
        pairCount: number;
        roundsResolved: number;
    };
    player: {
        aliveFlag: boolean;
        blood: number;
        conditions: number[];
        fatalConditions: number[];
        woundSlots: number;
        inventoryItemCount: number;
        wouldDie: boolean;
        triggers: string[];
    };
    ai: {
        id: string;
        creatureId: number;
        templateId: number;
        faction: number;
        blood: number;
        conditions: number[];
        fatalConditions: number[];
        woundSlots: number;
        asleep: boolean;
        corpseId: number | null;
        corpseTreasureTableExists: boolean;
        corpseTreasureGroups: number;
        corpseTreasureEntries: number;
        wouldDie: boolean;
        triggers: string[];
    };
    groundAndCamps: {
        tileIndex: number;
        groundItemCount: number;
        groundItemIds: string[];
        groundUids: number[];
        campCount: number;
        campItemsMax: number;
        campItemCount: number;
        campContentsCount: number;
        camps: { uid: number; defId: string; contents: number }[];
    };
    guards: {
        deathSettlementEnabled: false;
        playerFatalTransactionsRefuse: true;
        aiFatalTransactionsRefuse: true;
        bloodNonPositiveTransactionsRefuse: true;
    };
};

export type CombatDeathAudit = {
    battlePresent: true;
    pairActorId: string; targetId: string;
    player: CombatDeathSubjectAudit;
    ai: CombatDeathSubjectAudit;
    settlementBlocked: true;
    deathSettlementEnabled: false;
    blockers: string[];
    existingGuards: {
        playerFatalTransactionsRefuse: true;
        aiFatalTransactionsRefuse: true;
        bloodNonPositiveTransactionsRefuse: true;
    };
    auditVersion: 2;
    steps: {
        player: CombatDeathStepAudit[];
        ai: CombatDeathStepAudit[];
        corpseLoot: CombatDeathStepAudit[];
        battleClose: CombatDeathStepAudit[];
    };
    stateSnapshot: CombatDeathStateSnapshot;
    blockerSnapshots: CombatDeathBlockerSnapshot[];
    readOnly: true;
};

export type BattleAIDeathStep = {
    step: 'death-state' | 'remove-ai' | 'generate-treasure' | 'drop-items' | 'capacity' | 'cleanup-battle' | 'update-world';
    as3: string;
    ok: true;
    detail: string;
    state: Record<string, unknown>;
};

export type BattleAIDeathDrop = {
    uid: number;
    defId: string;
    source: 'corpse-treasure' | 'ai-item';
    placedIn: 'ground' | 'camp';
    containerUid: number;
    containerDefId: string;
    x: number;
    y: number;
};

export type BattleAIDeathSettlement = {
    creatureId: number;
    templateId: number;
    name: string;
    corpseId: number;
    deathState: {
        alive: false;
        removedFromBattle: true;
        removedFromMap: true;
        fatalConditions: number[];
        blood: number;
        conditionsBefore: number[];
    };
    steps: BattleAIDeathStep[];
    battleBefore: { combatants: string[]; pairCount: number; roundsResolved: number };
    battleAfter: { closed: boolean; combatants: string[]; pairCount: number };
    corpseTreasure: {
        tableId: number;
        groups: number;
        entries: number;
        generatedUids: number[];
        generated: { uid: number; defId: string; contents: number }[];
        trace: LootRollTrace[];
    };
    aiItems: {
        rootUids: number[];
        items: { uid: number; defId: string; contents: number; componentOf: number | null }[];
    };
    drops: BattleAIDeathDrop[];
    capacity: {
        groundContainerUid: number;
        groundBefore: number;
        groundAfter: number;
        campCount: number;
        campItemsMax: number;
        campBefore: number;
        campAfter: number;
        campContentsBefore: number;
        campContentsAfter: number;
    };
    postCombat: {
        conditionsAfterDrops: number[];
        condition376Added: boolean;
        removedPostCombat: number[];
        removed506: boolean;
        playerConditionsAfter: number[];
        conditionQueueModeled: true;
        killQueueModeled: true;
        despawnQueue: boolean;
    };
    messages: { text: string; color?: number }[];
    rolls: number[];
    draws: number;
    rngCursor: number;
};

export type BattlePlayerDeathStep = {
    step: 'alive-setter' | 'player-killcreature' | 'creature-killcreature' | 'remove-battle' |
        'post-death-conditions' | 'update-player' | 'check-player-death' | 'end-game' |
        'log-stats' | 'delete-save' | 'game-over' | 'update-world';
    as3: string;
    ok: true;
    detail: string;
    state: Record<string, unknown>;
};

export type BattlePlayerDeathSettlement = {
    playerName: string;
    deathState: {
        aliveBefore: boolean;
        alive: false;
        deathReason: string;
        fatalConditions: number[];
        fatalDescriptions: string[];
        fatalDescriptionText: string;
        blood: number;
        bloodNonPositive: boolean;
        conditionsBefore: number[];
        conditionsAfter: number[];
        removedFromBattle: boolean;
        removedFromHex: true;
        socketedTransferred: number;
    };
    steps: BattlePlayerDeathStep[];
    battleBefore: {
        present: boolean;
        combatants: string[];
        pairCount: number;
        roundsResolved: number;
        aiId: string | null;
        aiConditionsBefore: number[];
    };
    battleAfter: { closed: true; combatants: string[]; pairCount: number };
    aiCleanup: {
        aiId: string;
        condition376Added: boolean;
        removedPostCombat: number[];
        removed506: boolean;
        conditionsAfter: number[];
    } | null;
    postCombat: {
        conditionQueueModeled: true;
        killQueueModeled: true;
        despawnQueue: boolean;
        conditionQueue: { id: number; delta: number }[];
        processReturnedEarly: true;
        appliedQueuedConditions: number[];
        killQueue: { deferred: boolean; clearedAtEndTurn: boolean };
        fatalConditionsPreserved: number[];
        removedConditions: number[];
    };
    gameStats: PlayerGameStats;
    gameOver: PlayerGameOverState;
    save: {
        key: string;
        rawBeforePresent: boolean;
        existedBefore: boolean;
        deleted: boolean;
    };
    messages: { text: string; color?: number }[];
    rolls: number[];
    rollsSupplied: number[];
    draws: number;
    rngCursor: number;
};

type PlayerDeathPreflightData = {
    playerName: string;
    fatalConditions: number[];
    fatalDescriptions: string[];
    fatalDescriptionText: string;
    blood: number;
    bloodNonPositive: boolean;
    conditionsBefore: number[];
    battleBefore: BattlePlayerDeathSettlement['battleBefore'];
    aiCreatureId: number | null;
    saveRawBefore: string | null;
    saveExistedBefore: boolean;
};

type AIDeathPreflightData = {
    creatureId: number;
    templateId: number;
    name: string;
    corpseId: number;
    corpseGroups: number;
    corpseEntries: number;
    fatalConditions: number[];
    blood: number;
    conditionsBefore: number[];
    aiRootUids: number[];
    battleBefore: { combatants: string[]; pairCount: number; roundsResolved: number };
    campContentsBefore: number;
    playerConditionsBefore: number[];
};

export class WorldSession {
    readonly grid: WorldGrid;
    readonly mapName: string;
    playerLeader: number;
    stats: { stats: PlayerStats; ignoredFields: string[] };
    readonly ignoredFields: string[] = [];
    readonly playerName: string;
    readonly messages: WorldMessage[];
    readonly unsupported: string[] = [];
    readonly remainingTriggers: TriggerRow[];
    readonly ai: CreatureWorld;
    readonly labels = new Map<string, string>();
    mapVisualVersion = 0;
    private preservedSave: (PreservedSaveFields & { migration: SaveMigrationMeta }) | null = null;
    readonly weatherSim: WeatherSim;
    weather: WeatherState | null = null;
    timeOfDay = 0;
    sheetIndex = 0;
    prevTimeOfDay = 0;
    readonly movesPerTurn: number;
    movesLeft: number;
    reserveRemaining: number;
    get sleepDebt(): number { return this.host.vitals.sleepDebt; }
    set sleepDebt(v: number) { this.host.vitals.sleepDebt = v; }
    get foodDebt(): number { return this.host.vitals.foodDebt; }
    set foodDebt(v: number) { this.host.vitals.foodDebt = v; }
    get waterDebt(): number { return this.host.vitals.waterDebt; }
    set waterDebt(v: number) { this.host.vitals.waterDebt = v; }
    get coreTemp(): number { return this.host.vitals.coreTemp; }
    set coreTemp(v: number) { this.host.vitals.coreTemp = v; }
    get blood(): number { return this.host.vitals.blood; }
    set blood(v: number) { this.host.vitals.blood = v; }
    get immune(): number { return this.host.vitals.immune; }
    set immune(v: number) { this.host.vitals.immune = v; }
    get pain(): number { return this.host.vitals.pain; }
    set pain(v: number) { this.host.vitals.pain = v; }
    get encumberance(): number { return this.host.inv.encumberance(); }
    currentHex: HexTile;
    visibleTiles: HexTile[] = [];
    readonly camera = { sprX: 300, sprY: 150, scrollX: 0, scrollY: 0 };
    hoveredHex: HexTile | null = null;
    spyMode = false;
    messageCollapsed = true;
    blocked: { triggerIds: number[]; encounterIds: number[]; encounterId: number; name: string; triggerNames: string[]; kind?: string; creatureId?: number; templateId?: number; reason?: string; combatPreview?: CombatPreview } | null = null;
    pendingWorldEncounter: { encounterIds: number[]; triggerIds: number[]; triggerNames: string[]; name: string; currentId: number } | null = null;
    lastTriggerScreening: TriggerScreeningAudit | null = null;
    lastEncounterQueueAudit: EncounterQueueAudit | null = null;
    battle: BattleState | null = null;
    battleEntry: { creatureId: number; templateId: number; at: { x: number; y: number }; reason: string } | null = null;
    battleLastAttempt: { creatureId: number; templateId: number; action: string; at: { x: number; y: number }; reason: string } | null = null;
    battleLastCheck: BattleLastCheck | null = null;
    battleLastExchange: BattleLastExchange | null = null;
    battleLastAIAttack: BattleLastAIAttack | null = null;
    battleLastMovement: BattleLastMovement | null = null;
    battleLastExit: BattleLastExit | null = null;
    battleLastOrderAudit: BattleOrderAudit | null = null;
    battleLastDeathAudit: CombatDeathAudit | null = null;
    battleLastAIDeath: BattleAIDeathSettlement | null = null;
    battleLastPlayerDeath: BattlePlayerDeathSettlement | null = null;
    battleLastAISelection: AISelectionResult | null = null;
    battleLastExchangeOrder: BattleExchangeResult | null = null;
    battleLastResponse: BattleLastResponse | null = null;
    battleLastQueue: BattleQueueResult | null = null;
    hostileBattleQueueAudit: HostileBattleQueueAudit | null = null;
    battleRoundLog: BattleRoundLogEntry[] = [];
    combatEncounterQueue: number[] = [];
    playerFactionRep = new Map<number, number>();
    combatTransactions: CombatTransactionRecord[] = [];
    private attackModeKey: string | null = null;
    private knownAttackModeKeys: string[] = [];
    pendingEncounters: number[] = [];
    lastMove: MoveResult | null = null;
    lastRoute: AutoWalkResult | null = null;
    turns = 0;
    mapVersion = 0;
    readonly randTriggerAreas: { id: number; name: string; x: number; y: number }[] = [];
    private inVisibility = false;
    private initializing = true;
    private conditionQueueActive = false;
    private conditionQueue = new Map<number, number>();
    private hungerCond = 104;
    private thirstCond = 105;
    private restCond = 103;
    private loadCond = 102;
    private tempCond = 63;
    // Creature sleep/rest flags and timers.
    asleep = false;
    hoursSlept = 0;
    lastSleepQualityUsed = 1;
    private m_bResting = false;
    private settingResting = false;
    dmRunning = false;
    detectionLevel = 0.25;
    floatyText = '';
    lastRestStopReason = '';
    autoTurnsAdvanced = 0;
    sleepQualityOverride: number | null = null; // legacy manual assignment value (with delta tracking)
    private sleepQualityManual: { value: number; baseSum: number } | null = null;
    private bloodCond = 173;
    private painCond = 177;
    private infectionCond = 181;
    private moralityCond = 861;
    readonly tileScavenge = new Map<string, { bScavenged: boolean; lastUpdateHour: number | null; siteUids: number[] }>();
    private productionTape: TurnRng | null = null;
    initialRestockDraws = 0;
    private productionTapeSource: (() => number) | null = null;
    private readonly productionViews = new WeakSet<object>();
    lastRewardMs = performance.now(); // DM.StartGame m_fLastReward = getTimer()
    lastTensionMs = performance.now();
    private testMonotonicNow: number | null = null;
    scavTutorialSeen = false; // FlxSave pref bScavTut (persisted in-session only)
    readonly hexInfo: HexInfoState = {
        text: 'Hex Movement and Tracking Info',
        x: 63,
        y: 625,
        width: 400,
        forHex: null,
    };

    constructor(
        private readonly host: WorldHost,
        mapName = 'MapMiniMichigan.png',
    ) {
        const data = host.data;
        this.playerName = host.playerName;
        this.messages = host.messages;
        this.unsupported = host.unsupportedWorld;
        this.movesPerTurn = data.playerBase.movesPerTurn;
        const mapDef = data.mapDefs.find((m) => m.name === mapName) ?? data.mapDefs[0];
        if (!mapDef) throw Error('maps.xml is empty; cannot create world map');
        this.mapName = mapDef.name;
        this.weatherSim = new WeatherSim(data);
        const randomized = randomizeTerrainDef(mapDef.def, Math.random);
        this.grid = loadHexMap(randomized, data.hexTypes);
        this.playerLeader = Number.isFinite(host.playerLeader) ? host.playerLeader! : Math.random();
        if (this.grid.missingTypes.length) {
            this.noteOnce(`地图中包含未定义的地形码: ${this.grid.missingTypes.join(', ')}`);
        }
        for (const [id, count] of host.conditions) {
            if (count > 0 && !data.conditions.has(id)) this.noteOnce(`未定义的条件 id: ${id}`);
        }
        this.stats = computePlayerStats(data, host.conditions, this.host.activeCampExtraMods?.());
        this.ignoredFields = [...this.stats.ignoredFields];
        this.movesLeft = this.movesPerTurn;
        this.reserveRemaining = 1 + (this.stats.stats.m_fMoveReserveRemainingMod ?? 0);
        this.remainingTriggers = data.triggers
            .filter((t) => !host.consumedTriggers.has(t.id))
            .map((t) => ({ ...t, area: { ...t.area }, hexTypes: [...t.hexTypes] }));

        // StartGame: UpdateDate -> weather, time of day and sheet selection.
        this.weather = this.weatherSim.updateWeather(host.date);
        const initialTod = getTimeOfDayHour(host.date.hour);
        if (initialTod !== this.prevTimeOfDay) this.emit('现在是 ' + timeOfDayString(host.date));
        this.prevTimeOfDay = initialTod;
        this.timeOfDay = initialTod;
        // FlxHexmap.nHexSheetIndex defaults to 0; LoadHexMap draws with sheet 0.
        this.sheetIndex = initialTod;

        // StartGame: every tile exploredState = 2, then Spawn at gamevars start tile.
        for (const tile of this.grid.tiles) tile.exploredState = 2;
        // RevealHex calls from the opening encounter chain (encounter 2 label etc.).
        for (const key of host.revealedHexes) {
            const [x, y] = key.split(',').map(Number);
            const tile = this.grid.getTile(x, y);
            if (tile && tile.exploredState === 2) tile.exploredState = 1;
        }
        for (const [key, label] of host.mapLabels) {
            if (label !== '') this.labels.set(key, label);
        }
        const startTile = this.grid.getTile(host.startHex.x, host.startHex.y) ?? this.grid.tiles[0];
        this.currentHex = startTile;
        startTile.visited = true;
        this.updateVisibility(startTile);
        // Teleports inside opening encounters call AlignPlayerToHex -> UpdateVisibility.
        let lastTile = startTile;
        for (const tp of host.teleportTrail) {
            const tile = this.grid.getTile(tp.x, tp.y);
            if (!tile) continue;
            tile.visited = true;
            lastTile = tile;
            this.updateVisibility(tile);
        }
        const finalHex = this.grid.getTile(host.hex.x, host.hex.y) ?? lastTile;
        if (finalHex !== this.currentHex) {
            finalHex.visited = true;
            this.currentHex = finalHex;
            this.updateVisibility(finalHex);
        }
        this.currentHex = finalHex;
        this.host.hex = { x: finalHex.col, y: finalHex.row };

        // StartGame: RandomizeEncounters (me_ trigger areas + condition 337/373)
        this.randomizeEncounters();
        // DM.Initialize defaults to zero starting creatures. Initialize map exclusions first.
        this.ai = new CreatureWorld(this.grid, data, this.remainingTriggers);
        this.ai.nowMsProvider = () => this.host.gameNowMs?.() ?? 0;
        this.ai.spawnStarting(0); // DM.Initialize.m_nStartingCreatureCount
        this.ai.leaveScent(this.currentHex, 'player', this.stats.stats.m_fScent, this.movesLeft, this.totalMovesPerTurn);

        // StartGame: CenterCamera(sprPlayer.m_sprImage) at the initial start tile;
        // AlignPlayerToHex does not recenter, so the camera stays on startTile.
        this.centerCameraOnHex(startTile);

        // StartGame: UpdatePlayer -> player.EndTurn(0, weather) -> UpdateStatus
        this.updateStatus();

        // DM.StartGame tail: RestockShops() populates every barter hex once at
        // new game start (day-change restock is handled in endDMTurn).
        let initialRestockDraws = 0;
        const initialRestock = this.restockShops(() => {
            initialRestockDraws += 1;
            return Math.random();
        });
        this.initialRestockDraws = initialRestockDraws;
        for (const message of initialRestock.unsupported) this.noteOnce(message);
        if (!initialRestock.ok) {
            this.noteOnce(`初始商店补货(RestockShops)失败并回滚: ${initialRestock.reason ?? '未知错误'}`);
        }

        // StartGame sets grpMsg.m_bIgnoreMessages = false just before these messages.
        this.initializing = false;
        if (this.blocked) {
            const label = `世界遭遇 #${this.blocked.encounterId}「${this.blocked.name}」`;
            this.emit(`未实现: ${label}已触发，世界地图在此停止结算。`, COLORS.bad);
        }
        // StartGame messages: "游戏开始." and explicit port limitation notice.
        this.emit('游戏开始.');
        this.emit(
            '移植说明: 生物来源/阵营/地图 AI 移动与追踪、商店补货已接入；战斗、敌人装备/搜刮、随机剧情结算、复杂手术与死亡 EndGame 尚未实现，进入这些分支将安全阻断。',
            COLORS.important,
        );
        this.noteOnce('复杂伤口治疗(手术/嵌物并发症)、战斗医疗与伤口EndGame死亡结算未实现（基础清洗/消毒/包扎/夹板/止痛药已实现）');
        // TimeDegrade / EquipDegrade hooks run in EndTurn, AlignPlayerToHex and EndDMTurn.
        this.noteOnce('世界遭遇(战斗/搜索等 Encounter 结算)未实现：触发器命中时阻止继续结算并提示');
        this.noteOnce('生物战斗、装备与掉落、搜刮/营地互动和路径点遭遇未移植；需要这些结算的分支安全停止');
        this.noteOnce('条件字段中的创伤/配方/债务等副作用字段未应用: ' + (this.ignoredFields.join(', ') || '(无)'));
        this.noteOnce('探索/DMC 音乐调度(PlayState.UpdateMusic)未接入；天气环境音循环与雨雪粒子已按 WeatherNode 实现');

        // StartGame: DM.EncounterCheck(tilCurrentHex,false,false)
        this.encounterCheck(this.currentHex, false, false);
    }

    emitMessageFromSession(text: string, color = COLORS.default): void {
        this.emit(text, color);
    }

    private emit(text: string, color = COLORS.default): void {
        if (this.initializing) return;
        this.host.message(text, color);
    }

    private rawAdd(id: number): void {
        if (!Number.isFinite(id) || id <= 0) return;
        if (this.conditionQueueActive) {
            this.queueConditionChange(id, 1);
            return;
        }
        const current = this.host.conditions.get(id) ?? 0;
        this.host.conditions.set(id, current + 1);
    }

    private rawRemove(id: number): void {
        if (this.conditionQueueActive) {
            if (!Number.isFinite(id) || id <= 0) return;
            this.queueConditionChange(id, -1);
            return;
        }
        const current = this.host.conditions.get(id) ?? 0;
        if (current <= 1) this.host.conditions.delete(id);
        else this.host.conditions.set(id, current - 1);
    }

    // Creature.AddCondition/RemoveCondition when m_bCondQueue is true: record the
    // delta instead of applying it. ProcessConditionQueue returns early while
    // Alive == false, so queued changes during death are retained but never applied.
    private queueConditionChange(id: number, delta: number): void {
        if (!Number.isFinite(id) || id <= 0) return;
        this.conditionQueue.set(id, (this.conditionQueue.get(id) ?? 0) + delta);
    }

    private queueConditionAdd(id: number, rng?: () => number): void {
        if (this.conditionQueueActive) {
            this.queueConditionChange(id, 1);
            return;
        }
        if (this.host.worldAddCondition) this.host.worldAddCondition(id, rng);
        else this.rawAdd(id);
    }

    private queueConditionRemove(id: number, rng?: () => number): void {
        if (this.conditionQueueActive) {
            this.queueConditionChange(id, -1);
            return;
        }
        if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(id, rng);
        else this.rawRemove(id);
    }

    private recomputeStats(): void {
        const next = computePlayerStats(this.host.data, this.host.conditions, this.host.activeCampExtraMods?.());
        if (this.sleepQualityManual) {
            next.stats.fSleepQuality = this.sleepQualityManual.value + ((next.stats.fSleepQuality - 1) - this.sleepQualityManual.baseSum);
        }
        this.stats = next;
        this.ignoredFields.length = 0;
        this.ignoredFields.push(...next.ignoredFields);
    }

    logUnimplemented(label: string): void {
        this.emit('未实现: ' + label, COLORS.important);
        this.noteOnce('未实现: ' + label);
    }

    private noteOnce(text: string): void {
        if (!this.unsupported.includes(text)) {
            this.unsupported.push(text);
            this.host.noteWorldUnsupported(text);
        }
    }

    // Creature base modes plus modes linked by actual inventory slot equipment.
    // Preserve manual selection; Player.AddAttackMode auto-selects a stronger, loaded new mode.
    attackModes(): PlayerAttackMode[] {
        const modes = playerAttackModes(this.host.data, this.host.inv);
        const previousKeys = this.knownAttackModeKeys;
        const previous = new Set(previousKeys);
        let selected = modes.find((m) => m.key === this.attackModeKey) ?? null;
        if (!selected && this.attackModeKey != null) {
            const oldIndex = previousKeys.indexOf(this.attackModeKey);
            if (oldIndex >= 0) {
                // Creature.RemoveAttackMode: removing an earlier or current mode
                // decrements the active index, then CurrentAttackMode clamps.
                let index = oldIndex;
                const currentKeys = new Set(modes.map((m) => m.key));
                for (let i = 0; i < previousKeys.length; i++) {
                    if (!currentKeys.has(previousKeys[i]) && i <= index) index--;
                }
                if (index >= modes.length) index = modes.length - 1;
                if (index < 0) index = 0;
                selected = modes[index] ?? null;
            }
        }
        if (!selected) selected = modes[0] ?? null;
        for (const mode of modes) {
            if (previous.has(mode.key) || !selected) continue;
            const strength = (m: PlayerAttackMode) => m.damageCut + m.damageBlunt;
            if (strength(mode) > strength(selected) && (!mode.chargeProfileIds.length || (mode.chargesLeft ?? 0) > 0)) {
                selected = mode;
            }
        }
        this.knownAttackModeKeys = modes.map((m) => m.key);
        this.attackModeKey = selected?.key ?? null;
        return modes;
    }

    get currentAttackMode(): PlayerAttackMode | null {
        return this.attackModes().find((m) => m.key === this.attackModeKey) ?? null;
    }

    changeAttackMode(direction: 1 | -1): PlayerAttackMode | null {
        if (this.host.alive === false || this.asleep) return this.currentAttackMode;
        if (this.blocked && !(this.blocked.kind === 'combat' && this.battle)) return this.currentAttackMode;
        const modes = this.attackModes();
        if (!modes.length) return null;
        const index = modes.findIndex((m) => m.key === this.attackModeKey);
        const nextKey = modes[(index + direction + modes.length) % modes.length].key;
        if (nextKey === this.attackModeKey) return this.currentAttackMode;
        this.attackModeKey = nextKey;
        if (this.battle) {
            // Creature.ChangeAttackMode: switching mode during battle adds
            // condition 157 (刚改变攻击模式) and Battle.TrimMoves re-evaluates
            // available moves. Availability is derived dynamically from
            // actor conditions, so the condition update is the authoritative trim.
            if (this.host.worldAddCondition) this.host.worldAddCondition(157);
            else this.rawAdd(157);
            this.recomputeStats();
            const playerActor = this.battle.combatants.find((a) => a.id === 'player');
            if (playerActor) this.syncBattlePlayerActor(playerActor);
        }
        return this.currentAttackMode;
    }

    // PlayState.ShowItems/ShowCamp/ShowCraft/ShowConditions: opening an
    // inventory-side panel while a battle exists on the current hex adds
    // temporary conditions 157/158 and re-evaluates player combat options.
    applyBattlePanelOpenEffects(): boolean {
        if (!this.battle) return false;
        if (this.host.worldAddCondition) {
            this.host.worldAddCondition(157);
            this.host.worldAddCondition(158);
        } else {
            this.rawAdd(157);
            this.rawAdd(158);
        }
        const playerActor = this.battle.combatants.find((a) => a.id === 'player');
        if (playerActor) this.syncBattlePlayerActor(playerActor);
        return true;
    }

    previewCreatureAction(creatureId: number, action: 'attack' | 'retreat' = 'attack', pairRoll?: number,
        sample?: { canSeeTarget?: boolean; requestedModeId?: number }): CombatPreview | null {
        const c = this.ai.creatures.find((v) => v.id === creatureId);
        const tile = c && this.grid.getTile(c.col, c.row);
        if (!c || !tile) return null;
        const mode = sample?.requestedModeId == null ? this.currentAttackMode :
            this.attackModes().find((m) => m.id === sample.requestedModeId) ?? null;
        return previewCombat({ creature: c, battleTile: tile,
            mode, requestedModeId: sample?.requestedModeId, action, ap: this.movesLeft,
            canSeeTarget: sample?.canSeeTarget ?? this.canSeeCreature(c), hasRangedTraining: this.hasCondition(87),
            playerConditions: new Set([...this.host.conditions].filter(([, count]) => count > 0).map(([id]) => id)), pairRoll });
    }

    private multiAIContactIssue(b: AIBlock): string | null {
        if (b.kind !== 'combat') return null;
        if (this.currentHex.col !== b.at.x || this.currentHex.row !== b.at.y) return null;
        const occupants = this.ai.at(this.currentHex);
        if (occupants.length <= 1) return null;
        const actors = [...occupants.map((c) => `ai:${c.id}`), 'player'];
        return `同格接触无法由当前正式战斗响应处理：目标格 (${this.currentHex.col},${this.currentHex.row}) 参与者 [${actors.join(', ')}]；阶段二十一仅支持单一 AI 与单一玩家的行动交换`;
    }

    private blockCreature(b: AIBlock): void {
        if (this.blocked) return;
        const multiIssue = this.multiAIContactIssue(b);
        if (multiIssue) {
            this.emit(`未实现: ${multiIssue}，本次回合已完整回滚。`, COLORS.bad);
            return;
        }
        if (b.kind === 'combat') {
            this.battleEntry = { creatureId: b.creatureId, templateId: b.templateId, at: { ...b.at },
                reason: b.reason };
            // A map contact is only a prospective battle: never create a pair with a
            // player still standing on the adjacent tile, or spend an RNG draw.
            if (this.currentHex.col === b.at.x && this.currentHex.row === b.at.y) {
                this.createBattleAtCurrentHex();
            }
        }
        const def = this.host.data.creatures.templates.get(b.templateId);
        const name = def?.namePublic || def?.namePrivate || String(b.templateId);
        const combatPreview = b.kind === 'combat' ? this.previewCreatureAction(b.creatureId) ?? undefined : undefined;
        const reason = combatPreview ? `${b.reason}；${combatPreview.reason}` : b.reason;
        this.blocked = {
            kind: b.kind, creatureId: b.creatureId, reason, ...(combatPreview ? { combatPreview } : {}),
            encounterId: b.encounterIds[0] ?? 0, encounterIds: [...b.encounterIds],
            triggerIds: [], triggerNames: [], name,
        };
        this.pendingEncounters = [...b.encounterIds];
        this.emit(`未实现: 生物 #${b.creatureId}「${name}」${reason}；世界结算已停止。`, COLORS.bad);
        this.noteOnce(`生物 ${b.kind} 阻断: #${b.creatureId} 模板 ${b.templateId} @${b.at.x},${b.at.y}: ${reason}`);
    }

    private findNaturalExclusiveEncounter(occupants: MapCreature[]): { creatureId: number; templateId: number;
        encounterId: number; reason: string } | null {
        const sorted = [...occupants].sort((a, b) => b.leader - a.leader);
        for (const c of sorted) {
            const def = this.host.data.creatures.templates.get(c.templateId);
            for (const id of def?.encounterIds ?? []) {
                const enc = this.host.data.encounters.get(id);
                if (!enc) continue;
                if (this.conditionsSatisfied(enc))
                    return { creatureId: c.id, templateId: c.templateId, encounterId: id,
                        reason: `生物专属遭遇 #${id} 尚未结算` };
            }
        }
        return null;
    }

    private removeAITreasureItems(c: MapCreature, itemId: string, count: number): number {
        if (!c.equipment) return 0;
        const restored = restoreAIInventory(this.host.data, c.id, c.equipment.inventory);
        if (restored.error || !restored.inv) throw Error(`AI 库存恢复失败: ${restored.error ?? 'unknown'}`);
        const res = restored.inv.removeByDefIdDetailed(itemId, { scope: 'player', count });
        if (res.blocked) throw Error(`AI 遭遇移除宝物 ${itemId} 失败: ${res.blocked.message}`);
        c.equipment.inventory = restored.inv.capturePlainState();
        const errors = validateAIInventoryPlain(c.equipment.inventory, this.host.data);
        if (errors.length > 0) throw Error(`AI 遭遇移除宝物后库存不变量失败: ${errors[0]}`);
        return res.removed.length;
    }

    // AICreature.HandleEncounter for the supported normal-encounter subset:
    // conditions on the AI, remove-treasure from its inventory, reward treasure
    // placed on its tile ground, then free-response selection and TriggerEncounter
    // chain queueing (preconditions checked against the AI itself).
    private handleAIEncounter(c: MapCreature, id: number, rng: () => number, nowMs: number): void {
        const data = this.host.data;
        const issue = aiTriggeredEncounterIssue(data, id);
        if (issue) throw Error(`AI 遭遇 #${id} 未支持: ${issue}`);
        const enc = data.encounters.get(id)!;
        for (const value of enc.conditionsRaw) {
            if (value > 1) addAICondition(data, c, value, { nowMs, rng });
            else if (value < -1) removeAICondition(data, c, -value, { nowMs, rng });
        }
        for (const item of generateTreasure(data, enc.removeTreasureId, rng)) {
            if (!item.id.includes('.') || item.count <= 0) continue;
            this.removeAITreasureItems(c, item.id, item.count);
        }
        const loot = generateTreasureLoot(data, this.host.inv, enc.treasureId, {
            param1: false,
            roll: rng,
            onUnsupported: (m) => this.host.noteWorldUnsupported(m),
        });
        if (loot.allTopUids.length > 0) {
            const hexKey = `${c.col},${c.row}`;
            const ground = this.host.inv.groundContainer(hexKey, true);
            if (!ground) throw Error(`AI 遭遇 #${id} 无法创建地块 ${hexKey} 地面容器`);
            for (const uid of loot.allTopUids) {
                const inst = this.host.inv.items.get(uid);
                if (inst?.def.group === 12) throw Error(`AI 遭遇 #${id} 奖励营地 ${inst.def.name} 尚未支持`);
            }
            const placed = this.host.inv.placeManyAuto(ground.uid, loot.allTopUids, { allowSub: true });
            if (placed.unplaced.length > 0) throw Error(`AI 遭遇 #${id} 奖励地面容量不足，已回滚`);
        }
        const ctx = {
            activeConditions: new Set(c.conditions),
            money: 0,
            hasCondition: (cid: number) => c.conditions.includes(cid),
        };
        const res = resolveNormalResponseRule(data, enc.responses, [], ctx, rng);
        if (res.targetId !== 1) {
            const target = data.encounters.get(res.targetId);
            if (!target) throw Error(`AI 遭遇 #${id} 响应目标 #${res.targetId} 不存在`);
            const targetIssue = aiTriggeredEncounterIssue(data, res.targetId);
            if (targetIssue) throw Error(`AI 遭遇 #${id} 响应目标 #${res.targetId} 未支持: ${targetIssue}`);
            if (aiEncounterPreconditionsOk(data, c, target)) c.encounterQueue.push(res.targetId);
        }
    }

    private processAIEncounterQueues(rng: () => number, nowMs: number): { ok: boolean; reason?: string } {
        const order = [...this.ai.creatures].sort((a, b) => b.leader - a.leader);
        for (const c of order) {
            while (c.encounterQueue.length > 0 && c.movesLeft > 0) {
                const id = c.encounterQueue.pop()!;
                try {
                    this.handleAIEncounter(c, id, rng, nowMs);
                } catch (error) {
                    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
                }
                c.movesLeft -= 1;
            }
        }
        return { ok: true };
    }

    private adoptAIEquipmentDrops(c: MapCreature, dropped: PlainInventoryState, droppedRoots: number[]):
        { ok: true; rootUids: number[] } | { ok: false; reason: string } {
        if (droppedRoots.length === 0) return { ok: true, rootUids: [] };
        const data = this.host.data;
        const inv = this.host.inv;
        const adopt = inv.adoptPlainItems(dropped, (id) => data.items.get(id), droppedRoots);
        if (!adopt.ok) return { ok: false, reason: adopt.reason };
        const tile = this.grid.getTile(c.col, c.row) ?? this.currentHex;
        const ground = inv.groundContainer(`${tile.col},${tile.row}`, true);
        if (!ground) return { ok: false, reason: '当前地块无法创建地面容器 93.4' };
        const campUids = [...(inv.tileCamps.get(tile.index) ?? [])];
        const rootUids = droppedRoots.filter((uid) => inv.items.has(uid));
        const tryPlace = (containerUid: number, uid: number): boolean => {
            if (!inv.items.has(containerUid)) return false;
            const placed = inv.placeManyAuto(containerUid, [uid], { allowSub: false });
            return placed.placed.includes(uid);
        };
        for (const uid of rootUids) {
            if (tryPlace(ground.uid, uid)) continue;
            let placed = false;
            for (const campUid of campUids) {
                if (tryPlace(campUid, uid)) { placed = true; break; }
            }
            if (!placed) {
                const item = inv.items.get(uid);
                return { ok: false, reason: `AI 初始装备掉落失败：地面与营地空间不足，无法放置 ${item?.def.name ?? ''}(${item?.defId ?? ''}, uid=${uid})` };
            }
        }
        return { ok: true, rootUids };
    }

    private reequipAIForSelection(c: MapCreature, pairRange: number | null):
        { ok: true; changed: boolean } | { ok: false; reason: string } {
        const eq = c.equipment;
        if (!eq) return { ok: false, reason: 'AI 装备尚未实例化，无法执行 EquipBestWeapon' };
        const condition151 = c.conditions.includes(151);
        if (!condition151) return { ok: true, changed: false };
        const data = this.host.data;
        const restored = restoreAIInventory(data, c.id, eq.inventory);
        if (restored.error || !restored.inv) return { ok: false, reason: `AI 库存恢复失败: ${restored.error ?? 'unknown'}` };
        const inv = restored.inv;
        const dropped: number[] = [];
        const result = runEquipBestWeaponAI(data, inv, eq, {
            pairRange, condition151: true,
            onDropped: (uids) => { for (const uid of uids) if (!dropped.includes(uid)) dropped.push(uid); },
        });
        if (!result.ok) return { ok: false, reason: result.reason };
        const split = splitDroppedAIInventory(inv.capturePlainState(), dropped);
        if (dropped.length > 0) {
            const adopted = this.adoptAIEquipmentDrops(c, split.dropped, dropped);
            if (!adopted.ok) return { ok: false, reason: adopted.reason };
        }
        eq.inventory = split.kept;
        eq.equippedAttackMode = eq.attackModes[eq.currentAttackModeIndex] ?? null;
        const errors = validateAIInventoryPlain(eq.inventory, data);
        if (errors.length > 0) return { ok: false, reason: `AI 私有库存不变量失败: ${errors.join('; ')}` };
        if (!eq.equippedAttackMode) return { ok: false, reason: 'EquipBestWeapon 后缺少当前攻击模式' };
        return { ok: true, changed: true };
    }

    private ensureNaturalAIEquipment(occupants: MapCreature[], rng: () => number):
        { ok: true } | { ok: false; creatureId: number; reason: string } {
        const before = occupants.map((c) => ({ id: c.id, equipment: c.equipment,
            equipmentUnresolved: c.equipmentUnresolved, startingTreasureUnresolved: c.startingTreasureUnresolved }));
        const restore = () => {
            for (const entry of before) {
                const c = this.ai.creatures.find((v) => v.id === entry.id);
                if (!c) continue;
                c.equipment = entry.equipment;
                c.equipmentUnresolved = entry.equipmentUnresolved;
                c.startingTreasureUnresolved = entry.startingTreasureUnresolved;
            }
        };
        for (const c of occupants) {
            if (c.equipment && !c.equipmentUnresolved && !c.startingTreasureUnresolved) continue;
            const validation = validateAIEquipmentTemplate(this.host.data, c.templateId);
            if (!validation.ok) {
                restore();
                return { ok: false, creatureId: c.id, reason: validation.reason };
            }
            try {
                const outcome = instantiateAIEquipment(this.host.data, {
                    creatureId: c.id, templateId: c.templateId, conditions: [...c.conditions],
                    roll: rng, pairRange: null,
                });
                if (!outcome.ok) {
                    restore();
                    return { ok: false, creatureId: c.id, reason: outcome.reason };
                }
                const dropped = this.adoptAIEquipmentDrops(c, outcome.dropped, outcome.droppedRoots);
                if (!dropped.ok) {
                    restore();
                    return { ok: false, creatureId: c.id, reason: dropped.reason };
                }
                c.equipment = outcome.state;
                c.startingTreasureUnresolved = false;
                c.equipmentUnresolved = false;
            } catch (error) {
                restore();
                return { ok: false, creatureId: c.id,
                    reason: error instanceof Error ? error.message : String(error) };
            }
        }
        return { ok: true };
    }

    // Only co-located *real* actors from CreatureWorld may enter Battle.  This
    // models initialization; equipment, AI moves and corpse loot remain blocked.
    createBattleAtCurrentHex(rng: () => number = Math.random): BattleState | null {
        if (this.battle) return this.battle;
        if (this.blocked && this.blocked.kind !== 'combat') return null;
        const occupants = this.ai.at(this.currentHex);
        if (occupants.length < 1 || occupants.length > 2 || this.host.alive === false) return null;
        if (occupants.some((c) => !this.host.data.creatures.templates.has(c.templateId))) return null;
        const aiStats = new Map<number, ReturnType<typeof computePlayerStats>['stats']>();
        const actors: BattleActor[] = [this.buildBattlePlayerActor()];
        for (const c of occupants) {
            const stats = computePlayerStats(this.host.data, conditionCountMap(c.conditions)).stats;
            aiStats.set(c.id, stats);
            actors.push(this.buildBattleAIActor(c, stats));
        }
        try {
            this.battle = makeBattle(this.currentHex, actors, this.weather?.bPrecip ?? false, rng,
                this.battleSightResolver(occupants, aiStats));
        } catch {
            return null; // invalid terrain/occupants: preserve the unmodified world
        }
        if (!this.battleEntry) {
            const first = occupants[0];
            this.battleEntry = { creatureId: first.id, templateId: first.templateId,
                at: { x: first.col, y: first.row }, reason: '同格真实生物战斗入口；结算仍安全阻断' };
        }
        return this.battle;
    }

    private buildBattlePlayerActor(): BattleActor {
        const playerMode = this.currentAttackMode;
        const ps = this.stats.stats;
        const playerArmor = this.playerArmorTotals();
        return { id: 'player', creatureId: null, templateId: 23, faction: 0,
            leader: this.playerLeader, conditions: [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id),
            asleep: this.asleep, modeId: playerMode?.id ?? null, modeType: playerMode?.type ?? null,
            modeRange: playerMode?.range ?? null, chargesLeft: playerMode?.chargesLeft ?? null,
            equipped: playerMode?.itemUid != null || !!playerMode, modeItemUid: playerMode?.itemUid ?? null,
            modeMorale: playerMode?.morale ?? 0, modeChargeProfiles: playerMode?.chargeProfileIds.length ?? 0,
            moraleHidden: 0,
            visibility: ps.m_fVisibility, light: ps.m_fLightLevel, minLight: ps.fMinLightLevel,
            detection: ps.m_fBaseDetectionLevel + this.detectionLevel, defense: ps.m_fDefense,
            sleepAwareness: ps.m_fSleepAwareness, morale: this.host.morale ?? 0,
            attDmgMult: ps.AttDmgMult, defDmgMult: ps.DefDmgMult, fatigueModifier: ps.m_fFatigueModifier,
            movesPerTurn: this.totalMovesPerTurn, movesLeft: this.movesLeft,
            encumberance: this.encumberance, armorCut: playerArmor.cut, armorBlunt: playerArmor.blunt,
            armorResolution: playerArmor.resolution,
            cover: 0, order: 0.5, alive: true, exitBattle: 0,
            moveId: null, targetId: null, moveLastId: null, targetLastId: null };
    }

    private buildBattleAIActor(c: MapCreature,
        stats: ReturnType<typeof computePlayerStats>['stats']): BattleActor {
        const template = this.host.data.creatures.templates.get(c.templateId);
        const aiEquipment = c.equipment && !c.equipmentUnresolved && !c.startingTreasureUnresolved ? c.equipment : null;
        const aiMode = aiEquipment?.equippedAttackMode ?? null;
        const aiArmor = this.aiArmorTotals(c);
        const aiWeight = this.aiEquipmentEncumberance(aiEquipment);
        return { id: `ai:${c.id}`, creatureId: c.id, templateId: c.templateId,
            faction: c.faction, leader: c.leader, conditions: [...c.conditions], asleep: c.asleep,
            modeId: aiMode?.modeId ?? null, modeType: aiMode?.type ?? null, modeRange: aiMode?.range ?? null,
            chargesLeft: aiEquipmentModeChargesLeft(this.host.data, aiEquipment!, aiMode),
            equipped: aiMode != null, modeItemUid: aiMode?.itemUid ?? null,
            modeMorale: aiMode?.morale ?? 0,
            modeChargeProfiles: aiMode ? aiMode.chargeProfileIds.length : null,
            moraleHidden: this.conditionFieldTotal(c.conditions, 'm_fMoraleHidden'),
            visibility: stats.m_fVisibility, light: stats.m_fLightLevel, minLight: stats.fMinLightLevel,
            detection: stats.m_fBaseDetectionLevel + c.detectionLevel, defense: stats.m_fDefense,
            sleepAwareness: stats.m_fSleepAwareness,
            morale: this.conditionFieldTotal(c.conditions, 'm_fMorale'),
            attDmgMult: stats.AttDmgMult, defDmgMult: stats.DefDmgMult,
            fatigueModifier: stats.m_fFatigueModifier,
            movesPerTurn: (template?.movesPerTurn ?? c.movesLeft) + stats.fMovesPerTurnModifier,
            movesLeft: c.movesLeft,
            encumberance: aiWeight, armorCut: aiArmor.cut, armorBlunt: aiArmor.blunt,
            armorResolution: aiArmor.resolution,
            cover: 0, order: 0.5, alive: true, exitBattle: 0,
            moveId: null, targetId: null, moveLastId: null, targetLastId: null };
    }

    private battleSightResolver(occupants: MapCreature[],
        aiStats: Map<number, ReturnType<typeof computePlayerStats>['stats']>):
        (a: BattleActor, b: BattleActor) => boolean | null {
        return (a, b) => {
            const occA = a.id === 'player' ? null : occupants.find((c) => `ai:${c.id}` === a.id);
            const occB = b.id === 'player' ? null : occupants.find((c) => `ai:${c.id}` === b.id);
            if (!occA && !occB) return false;
            if (!occA) return this.canSeeCreature(occB!);
            if (!occB) {
                const stats = aiStats.get(occA.id)!;
                return canDetect({ asleep: occA.asleep, detection: stats.m_fBaseDetectionLevel + occA.detectionLevel,
                    minLight: stats.fMinLightLevel }, { tile: this.currentHex, visibility: this.stats.stats.m_fVisibility,
                    light: this.stats.stats.m_fLightLevel }, this.timeOfDay);
            }
            const statsA = aiStats.get(occA.id)!;
            const statsB = aiStats.get(occB.id)!;
            return canDetect({ asleep: occA.asleep, detection: statsA.m_fBaseDetectionLevel + occA.detectionLevel,
                minLight: statsA.fMinLightLevel }, { tile: this.currentHex, visibility: statsB.m_fVisibility,
                light: statsB.m_fLightLevel }, this.timeOfDay);
        };
    }

    private conditionFieldTotal(conditions: number[], field: string): number {
        const counts = new Map<number, number>();
        for (const id of conditions) counts.set(id, (counts.get(id) ?? 0) + 1);
        let total = 0;
        for (const [id, count] of counts) {
            const def = this.host.data.conditions.get(id);
            if (!def) continue;
            const times = def.stackable ? count : 1;
            for (let i = 0; i < def.fieldNames.length; i++) {
                if (def.fieldNames[i] !== field) continue;
                const mod = Number(def.modifiers[i] ?? 0);
                if (Number.isFinite(mod)) total += mod * times;
            }
        }
        return total;
    }

    private monotonicNow(): number {
        return this.testMonotonicNow ?? performance.now();
    }

    debugSetMonotonicNowForTest(ms: number | null): number {
        if (ms == null) {
            this.testMonotonicNow = null;
            return this.monotonicNow();
        }
        if (!Number.isFinite(ms)) throw Error('单调时钟测试值必须是有限数字');
        if (this.testMonotonicNow === null) this.lastTensionMs = ms;
        this.testMonotonicNow = ms;
        return ms;
    }

    debugTensionClockState(): { nowMs: number; lastTensionMs: number; elapsedMs: number } {
        const nowMs = this.monotonicNow();
        return { nowMs, lastTensionMs: this.lastTensionMs, elapsedMs: nowMs - this.lastTensionMs };
    }

    debugAddAIConditionForTest(creatureId: number, conditionId: number, rolls: number[] = []): boolean {
        const c = this.ai.creatures.find((v) => v.id === creatureId);
        if (!c) return false;
        const q = [...rolls];
        addAICondition(this.host.data, c, conditionId, {
            nowMs: this.monotonicNow(),
            rng: () => q.shift() ?? 0.5,
        });
        return true;
    }

    captureCombatWorldSnapshot(): CombatWorldSnapshot {
        const clone = <T>(value: T): T => value == null ? value : JSON.parse(JSON.stringify(value)) as T;
        return {
            date: { ...this.host.date }, lastTensionMs: this.lastTensionMs,
            turns: this.turns, movesLeft: this.movesLeft, reserveRemaining: this.reserveRemaining,
            asleep: this.asleep, hoursSlept: this.hoursSlept, lastSleepQualityUsed: this.lastSleepQualityUsed,
            resting: this.m_bResting, detectionLevel: this.detectionLevel, floatyText: this.floatyText,
            lastRestStopReason: this.lastRestStopReason, autoTurnsAdvanced: this.autoTurnsAdvanced,
            sleepQualityOverride: this.sleepQualityOverride,
            sleepQualityManual: this.sleepQualityManual ? { ...this.sleepQualityManual } : null,
            weather: clone(this.weather), weatherLast: clone(this.weatherSim.last),
            timeOfDay: this.timeOfDay, sheetIndex: this.sheetIndex,
            prevTimeOfDay: this.prevTimeOfDay,
            conditions: [...this.host.conditions.entries()],
            conditionStartMs: this.host.conditionStartMs ? [...this.host.conditionStartMs.entries()] : [],
            crippled: [...(this.host.crippled ?? [])].sort((a, b) => a - b),
            immunities: [...(this.host.immunities ?? [])].sort((a, b) => a - b),
            visited: [...(this.host.visited ?? [])],
            visits: clone(this.host.visits ?? []),
            transitions: clone(this.host.transitions ?? []),
            leftFacility: this.host.leftFacility ?? false,
            randTriggerAreas: this.randTriggerAreas.map((a) => ({ ...a })),
            vitals: { ...this.host.vitals },
            vitalsBase: this.host.vitalsBase ? { ...this.host.vitalsBase } : undefined,
            alive: this.host.alive !== false, deathReason: this.host.deathReason ?? '',
            startDate: { ...(this.host.startDate ?? this.host.date) },
            gameStats: clone(this.host.gameStats ?? null),
            gameOver: clone(this.host.gameOver ?? null),
            morale: this.host.morale ?? 0, money: this.host.money,
            revealedHexes: [...this.host.revealedHexes],
            mapLabels: [...this.host.mapLabels.entries()],
            teleportTrail: this.host.teleportTrail.map((p) => ({ ...p })),
            inv: this.host.inv.captureState(),
            wounds: this.host.wounds.captureState(),
            woundAudit: this.host.wounds.captureAuditState(),
            ai: this.ai.captureState(),
            battle: clone(this.battle), battleEntry: clone(this.battleEntry),
            battleLastAttempt: clone(this.battleLastAttempt),
            battleLastCheck: clone(this.battleLastCheck),
            battleLastExchange: clone(this.battleLastExchange),
            battleLastAIAttack: clone(this.battleLastAIAttack),
            battleLastMovement: clone(this.battleLastMovement),
            battleLastExit: clone(this.battleLastExit),
            battleLastOrderAudit: clone(this.battleLastOrderAudit),
            battleLastDeathAudit: clone(this.battleLastDeathAudit),
            battleLastAIDeath: clone(this.battleLastAIDeath),
            battleLastPlayerDeath: clone(this.battleLastPlayerDeath),
            battleLastAISelection: clone(this.battleLastAISelection),
            battleLastExchangeOrder: clone(this.battleLastExchangeOrder),
            battleLastResponse: clone(this.battleLastResponse),
            battleLastQueue: clone(this.battleLastQueue),
            hostileBattleQueueAudit: clone(this.hostileBattleQueueAudit),
            battleRoundLog: clone(this.battleRoundLog),
            combatEncounterQueue: [...this.combatEncounterQueue],
            playerFactionRep: [...this.playerFactionRep.entries()],
            blocked: clone(this.blocked), pendingEncounters: [...this.pendingEncounters],
            pendingWorldEncounter: clone(this.pendingWorldEncounter),
            remainingTriggers: [...this.remainingTriggers],
            consumedTriggers: [...this.host.consumedTriggers],
            attackModeKey: this.attackModeKey, knownAttackModeKeys: [...this.knownAttackModeKeys],
            currentHex: { x: this.currentHex.col, y: this.currentHex.row },
            mapVersion: this.mapVersion, lastMove: clone(this.lastMove),
            visibleTiles: this.visibleTiles.map((t) => ({ x: t.col, y: t.row })),
            exploredTiles: this.grid.tiles.filter((t) => t.exploredState !== 2 || t.visited)
                .map((t) => ({ index: t.index, exploredState: t.exploredState, visited: t.visited })),
            tileScavenge: [...this.tileScavenge.entries()].map(([key, st]) =>
                [key, { bScavenged: st.bScavenged, lastUpdateHour: st.lastUpdateHour, siteUids: [...st.siteUids] }]),
            scavTutorialSeen: this.scavTutorialSeen,
            playerLeader: this.playerLeader,
            skills: [...(this.host.skills ?? [])],
            traits: [...(this.host.traits ?? [])],
            knownRecipeIds: [...(this.host.knownRecipeIds ?? [])],
            startHex: { ...this.host.startHex },
            camera: { sprX: this.camera.sprX, sprY: this.camera.sprY, scrollX: this.camera.scrollX, scrollY: this.camera.scrollY },
            tileScents: this.grid.tiles.filter((t) => t.scent !== 0 || t.scentOwner != null)
                .map((t) => ({ index: t.index, scent: t.scent, scentOwner: t.scentOwner ?? null })),
            pointerConditions: {
                hungerCond: this.hungerCond, thirstCond: this.thirstCond, restCond: this.restCond,
                loadCond: this.loadCond, tempCond: this.tempCond, bloodCond: this.bloodCond,
                painCond: this.painCond, infectionCond: this.infectionCond, moralityCond: this.moralityCond,
            },
            engineUnsupported: this.host.captureUnsupported ? this.host.captureUnsupported() : [],
            unsupportedWorld: [...this.unsupported],
        };
    }

    restoreCombatWorldSnapshot(snap: CombatWorldSnapshot): void {
        const clone = <T>(value: T): T => value == null ? value : JSON.parse(JSON.stringify(value)) as T;
        this.host.inv.restoreState(snap.inv);
        this.host.wounds.restoreState(snap.wounds);
        this.host.wounds.restoreAuditState(snap.woundAudit);
        this.host.conditions.clear();
        for (const [id, count] of snap.conditions) this.host.conditions.set(id, count);
        if (this.host.conditionStartMs) {
            this.host.conditionStartMs.clear();
            for (const [id, start] of snap.conditionStartMs) this.host.conditionStartMs.set(id, start);
        }
        if (this.host.crippled) {
            this.host.crippled.clear();
            for (const code of snap.crippled ?? []) this.host.crippled.add(code);
        }
        if (this.host.immunities) {
            this.host.immunities.clear();
            for (const id of snap.immunities ?? []) this.host.immunities.add(id);
        }
        if (this.host.visited && Array.isArray(snap.visited))
            this.host.visited.splice(0, this.host.visited.length, ...snap.visited);
        if (this.host.visits && Array.isArray(snap.visits))
            this.host.visits.splice(0, this.host.visits.length, ...clone(snap.visits));
        if (this.host.transitions && Array.isArray(snap.transitions))
            this.host.transitions.splice(0, this.host.transitions.length, ...clone(snap.transitions));
        if (snap.leftFacility !== undefined) this.host.leftFacility = snap.leftFacility;
        this.randTriggerAreas.splice(0, this.randTriggerAreas.length,
            ...(snap.randTriggerAreas ?? []).map((a) => ({ ...a })));
        Object.assign(this.host.date, snap.date);
        this.lastTensionMs = Number.isFinite(snap.lastTensionMs) ? snap.lastTensionMs : this.monotonicNow();
        Object.assign(this.host.vitals, snap.vitals);
        if (this.host.vitalsBase && snap.vitalsBase) Object.assign(this.host.vitalsBase, snap.vitalsBase);
        this.host.alive = snap.alive;
        this.host.deathReason = snap.deathReason;
        if (this.host.startDate) Object.assign(this.host.startDate, snap.startDate);
        this.host.gameStats = clone(snap.gameStats);
        this.host.gameOver = clone(snap.gameOver);
        if (this.host.morale !== undefined) this.host.morale = snap.morale;
        this.host.money = snap.money;
        this.host.revealedHexes.clear();
        for (const key of snap.revealedHexes) this.host.revealedHexes.add(key);
        this.host.mapLabels.clear();
        for (const [key, label] of snap.mapLabels) this.host.mapLabels.set(key, label);
        this.host.teleportTrail.length = 0;
        for (const p of snap.teleportTrail) this.host.teleportTrail.push({ ...p });
        this.turns = snap.turns; this.movesLeft = snap.movesLeft; this.reserveRemaining = snap.reserveRemaining;
        this.asleep = snap.asleep; this.hoursSlept = snap.hoursSlept;
        this.lastSleepQualityUsed = snap.lastSleepQualityUsed; this.m_bResting = snap.resting;
        this.detectionLevel = snap.detectionLevel; this.floatyText = snap.floatyText;
        this.lastRestStopReason = snap.lastRestStopReason; this.autoTurnsAdvanced = snap.autoTurnsAdvanced;
        this.sleepQualityOverride = snap.sleepQualityOverride;
        this.sleepQualityManual = snap.sleepQualityManual ? { ...snap.sleepQualityManual } : null;
        this.weather = clone(snap.weather); this.weatherSim.last = clone(snap.weatherLast) ?? null;
        this.timeOfDay = snap.timeOfDay;
        this.sheetIndex = snap.sheetIndex; this.prevTimeOfDay = snap.prevTimeOfDay;
        this.ai.restoreState(snap.ai);
        this.battle = clone(snap.battle); this.battleEntry = clone(snap.battleEntry);
        this.battleLastAttempt = clone(snap.battleLastAttempt);
        this.battleLastCheck = clone(snap.battleLastCheck);
        this.battleLastExchange = clone(snap.battleLastExchange);
        this.battleLastAIAttack = clone(snap.battleLastAIAttack);
        this.battleLastMovement = clone(snap.battleLastMovement);
        this.battleLastExit = clone(snap.battleLastExit);
        this.battleLastOrderAudit = clone(snap.battleLastOrderAudit);
        this.battleLastDeathAudit = clone(snap.battleLastDeathAudit);
        this.battleLastAIDeath = clone(snap.battleLastAIDeath);
        this.battleLastPlayerDeath = clone(snap.battleLastPlayerDeath);
        this.battleLastAISelection = clone(snap.battleLastAISelection);
        this.battleLastExchangeOrder = clone(snap.battleLastExchangeOrder);
        this.battleLastResponse = clone(snap.battleLastResponse);
        this.battleLastQueue = snap.battleLastQueue ? clone(snap.battleLastQueue) : null;
        this.hostileBattleQueueAudit = snap.hostileBattleQueueAudit ? clone(snap.hostileBattleQueueAudit) : null;
        this.battleRoundLog = clone(snap.battleRoundLog);
        this.combatEncounterQueue = [...snap.combatEncounterQueue];
        this.playerFactionRep.clear();
        for (const [faction, value] of snap.playerFactionRep) this.playerFactionRep.set(faction, value);
        this.blocked = clone(snap.blocked);
        this.pendingWorldEncounter = clone(snap.pendingWorldEncounter ?? null);
        this.lastTriggerScreening = null;
        this.lastEncounterQueueAudit = null;
        this.pendingEncounters = [...snap.pendingEncounters];
        this.remainingTriggers.splice(0, this.remainingTriggers.length, ...snap.remainingTriggers);
        this.host.consumedTriggers.clear();
        for (const id of snap.consumedTriggers) this.host.consumedTriggers.add(id);
        this.attackModeKey = snap.attackModeKey;
        this.knownAttackModeKeys = [...snap.knownAttackModeKeys];
        const tile = this.grid.getTile(snap.currentHex.x, snap.currentHex.y);
        if (tile) this.currentHex = tile;
        this.host.hex = { x: this.currentHex.col, y: this.currentHex.row };
        this.mapVersion = snap.mapVersion;
        this.lastMove = clone(snap.lastMove);
        this.visibleTiles = snap.visibleTiles.map((p) => this.grid.getTile(p.x, p.y)).filter((t): t is HexTile => !!t);
        for (const t of this.grid.tiles) { t.exploredState = 2; t.visited = false; }
        for (const e of snap.exploredTiles ?? []) {
            const t = this.grid.getByIndex(e.index);
            if (t) { t.exploredState = e.exploredState; t.visited = e.visited; }
        }
        this.tileScavenge.clear();
        for (const [key, st] of snap.tileScavenge ?? []) {
            this.tileScavenge.set(key, { bScavenged: st.bScavenged, lastUpdateHour: st.lastUpdateHour,
                siteUids: [...st.siteUids] });
        }
        this.scavTutorialSeen = snap.scavTutorialSeen === true;
        this.syncMapReveals();
        this.playerLeader = Number.isFinite(snap.playerLeader) ? snap.playerLeader : this.playerLeader;
        this.host.playerLeader = this.playerLeader;
        if (this.host.skills && Array.isArray(snap.skills))
            this.host.skills.splice(0, this.host.skills.length, ...snap.skills);
        if (this.host.traits && Array.isArray(snap.traits))
            this.host.traits.splice(0, this.host.traits.length, ...snap.traits);
        if (this.host.knownRecipeIds && Array.isArray(snap.knownRecipeIds))
            this.host.knownRecipeIds.splice(0, this.host.knownRecipeIds.length, ...snap.knownRecipeIds);
        if (this.host.startHex && snap.startHex) Object.assign(this.host.startHex, snap.startHex);
        Object.assign(this.camera, snap.camera);
        for (const t of this.grid.tiles) { t.scent = 0; t.scentOwner = null; }
        for (const s of snap.tileScents) {
            const t = this.grid.tiles[s.index];
            if (t) { t.scent = s.scent; t.scentOwner = s.scentOwner; }
        }
        if (snap.pointerConditions) {
            this.hungerCond = snap.pointerConditions.hungerCond;
            this.thirstCond = snap.pointerConditions.thirstCond;
            this.restCond = snap.pointerConditions.restCond;
            this.loadCond = snap.pointerConditions.loadCond;
            this.tempCond = snap.pointerConditions.tempCond;
            this.bloodCond = snap.pointerConditions.bloodCond;
            this.painCond = snap.pointerConditions.painCond;
            this.infectionCond = snap.pointerConditions.infectionCond;
            this.moralityCond = snap.pointerConditions.moralityCond;
        }
        this.host.restoreUnsupported?.(snap.engineUnsupported ?? []);
        if (snap.unsupportedWorld) this.unsupported.splice(0, this.unsupported.length, ...snap.unsupportedWorld);
        this.recomputeStats();
    }

    private combatCoreFingerprint(): string {
        const conditions = [...this.host.conditions.entries()].filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]);
        return JSON.stringify({
            date: this.host.date, turns: this.turns, ap: this.movesLeft,
            asleep: this.asleep, resting: this.resting, hoursSlept: this.hoursSlept,
            sleepDebt: this.sleepDebt, foodDebt: this.foodDebt, waterDebt: this.waterDebt,
            coreTemp: this.host.vitals.coreTemp, vitals: this.host.vitals,
            conditions, inventory: this.host.inv.snapshot(), wounds: this.host.wounds.snapshot(),
            creatures: this.ai.creatures.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row,
                movesLeft: c.movesLeft, conditions: [...c.conditions], conditionStartMs: { ...c.conditionStartMs },
                immunities: [...c.immunities], activity: c.activity,
                sleepDebt: c.sleepDebt, foodDebt: c.foodDebt, waterDebt: c.waterDebt, asleep: c.asleep,
                vitals: c.vitals, wounds: c.wounds, initialWoundUnresolved: c.initialWoundUnresolved,
                headHomeSleep: c.headHomeSleep, headHomeLoot: c.headHomeLoot,
                lastFail: c.lastFail, lastFailTimer: c.lastFailTimer, leader: c.leader, spied: c.spied === true,
                factionRep: [...c.factionRep.entries()].sort((a, b) => a[0] - b[0]),
                home: c.home, waypoints: c.waypoints, encounterQueue: [...c.encounterQueue],
                equipmentUnresolved: c.equipmentUnresolved, startingTreasureUnresolved: c.startingTreasureUnresolved,
                equipment: c.equipment })),
            blocked: this.blocked, pendingEncounters: this.pendingEncounters,
            pendingWorldEncounter: this.pendingWorldEncounter,
            currentHex: { x: this.currentHex.col, y: this.currentHex.row },
            weather: this.weather, vitalsBase: this.host.vitalsBase,
            consumedTriggers: [...this.host.consumedTriggers],
            remainingTriggerIds: this.remainingTriggers.map((t) => t.id),
        });
    }

    private recordCombatTransaction(record: CombatTransactionRecord): void {
        this.combatTransactions.push(record);
        if (this.combatTransactions.length > 64) this.combatTransactions.splice(0, this.combatTransactions.length - 64);
    }

    private captureSaveRawForRollback(): { available: boolean; raw: string | null } {
        if (!this.host.readSaveGameRaw) return { available: false, raw: null };
        try {
            return { available: true, raw: this.host.readSaveGameRaw() };
        } catch {
            return { available: false, raw: null };
        }
    }

    private restoreSaveRawForRollback(saved: { available: boolean; raw: string | null }): void {
        if (saved.available && this.host.restoreSaveGameRaw) this.host.restoreSaveGameRaw(saved.raw);
    }

    // Minimal combat transaction boundary. Only Battle/CombatPair model
    // initialization can commit; world settlement and battle moves refuse
    // atomically with the core-state fingerprint and RNG cursor restored.
    runCombatTransactionCreate(rolls: number[] = []): { record: CombatTransactionRecord; battle: BattleState | null; rngCursor: number } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const prevBattle = this.battle;
        const result = runCombatTransaction<{ existing: BattleState | null; occupants: number }>({
            kind: 'battle-create', action: 'create-battle', rng,
            capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                if (this.host.alive === false) return { ok: false, reason: '角色已死亡，不能创建战斗事务' };
                const occupants = this.ai.at(this.currentHex);
                if (!occupants.length) return { ok: false, reason: '玩家与真实生物未同格，不能创建战斗事务' };
                if (this.blocked && this.blocked.kind !== 'combat')
                    return { ok: false, reason: '当前存在其他未结算世界事件，不能创建战斗事务' };
                if (occupants.some((c) => !this.host.data.creatures.templates.has(c.templateId)))
                    return { ok: false, reason: '同格生物模板未解析，不能创建战斗事务' };
                if (!this.battle && occupants.length > 2)
                    return { ok: false, reason: '同格存在超过两个真实 AI（多个真实 AI）；阶段二十八仅支持最多两个 AI 对手，禁止推断多人战斗顺序' };
                if (this.hasCondition(500) || occupants.some((c) => c.conditions.includes(500)))
                    return { ok: false, reason: '条件 500 退出战斗期间不能重新创建战场' };
                return { ok: true, value: { existing: this.battle, occupants: occupants.length } };
            },
            apply: (value, txRng) => {
                if (value.existing) return;
                const created = this.createBattleAtCurrentHex(txRng);
                if (!created) throw Error('Battle 初始化失败：同格地形/角色范围无效');
            },
            validate: (value) => {
                const b = this.battle;
                if (!b) return '战斗事务未生成 Battle 模型';
                if (b.roundsResolved !== 0) return '战斗事务不得结算回合';
                if (b.hoursPerTurn !== 0.01) return '战斗事务时间步长与原版 0.01 不符';
                if (b.settlement !== 'blocked-unresolved-equipment') return '战斗事务结算状态必须保持阻断';
                const actors = value.occupants + 1;
                if (b.combatants.length !== actors) return 'Battle 角色数量与同格真实角色不符';
                if (b.pairs.length !== actors * (actors - 1)) return 'CombatPair 双向配对数量不符';
                if (!b.pairs.every((p) => Number.isFinite(p.range))) return 'CombatPair 随机距离无效';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                battle: this.battle ? {
                    pairs: this.battle.pairs.length, cover: this.battle.cover, ground: this.battle.ground,
                    range: this.battle.pairs[0]?.range ?? null, roundsResolved: this.battle.roundsResolved,
                    hoursPerTurn: this.battle.hoursPerTurn, settlement: this.battle.settlement,
                    orderVerified: this.battle.orderVerified,
                } : null,
                occupants: value?.occupants ?? null, existing: value?.existing != null,
            }),
            commitReason: prevBattle ? '战场已存在，事务无副作用' :
                '创建只读 Battle/CombatPair 模型；未推进时间、AP、物品、伤口或睡眠',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, battle: this.battle, rngCursor: result.rngCursor };
    }

    private combatQueueStableFingerprint(): string {
        return JSON.stringify({
            date: this.host.date, turns: this.turns, movesLeft: this.movesLeft,
            conditions: [...this.host.conditions.entries()].filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]),
            inventory: this.host.inv.snapshot(), wounds: this.host.wounds.snapshot(),
            ai: this.ai.captureState(), currentHex: { x: this.currentHex.col, y: this.currentHex.row },
            playerFactionRep: [...this.playerFactionRep.entries()].sort((a, b) => a[0] - b[0]),
            messages: this.messages.length, unsupported: this.unsupported.length,
        });
    }

    private sameFactionAttackIssue(battle: BattleState, actorId: string, targetId: string): string | null {
        const us = battle.combatants.find((a) => a.id === actorId);
        const them = battle.combatants.find((a) => a.id === targetId);
        if (!us || !them) return null;
        if (us.faction === them.faction)
            return `同阵营目标 ${targetId}（阵营 ${us.faction}）禁止攻击`;
        return null;
    }

    hostileQueueAudit(): HostileBattleQueueAudit {
        const entries: HostileBattleQueueEntry[] = [];
        for (let index = 0; index < this.grid.tiles.length; index++) {
            const tile = this.grid.tiles[index];
            if (tile === this.currentHex) continue;
            const occupants = this.ai.at(tile);
            if (occupants.length <= 1) continue;
            // DM.UpdateCreatures: tile.m_vOccupants.length > 1 and some other
            // occupant has a different faction and no condition 500.
            const hostile = occupants.some((a) => occupants.some((b) =>
                b.id !== a.id && b.faction !== a.faction && !b.conditions.includes(500)));
            if (!hostile) continue;
            const sorted = [...occupants].sort((a, b) => b.leader - a.leader);
            const factions = [...new Set(occupants.map((c) => c.faction))].sort((a, b) => a - b);
            const activeFactions = [...new Set(occupants.filter((c) => !c.conditions.includes(500))
                .map((c) => c.faction))].sort((a, b) => a - b);
            entries.push({
                tile: { x: tile.col, y: tile.row, index },
                combatants: sorted.map((c) => `ai:${c.id}`),
                factions, activeFactions,
                reason: `AI 敌对队列: 地块 (${tile.col},${tile.row}) 存在不同阵营 ${factions.join('/')} 同格且未结算战斗`,
            });
        }
        return { entries, count: entries.length };
    }

    // Stage 73 Battle.AddCreature/ProcessAddQueue transaction: a co-located AI
    // bystander joins an existing battle. Queue processing consumes one FLAT
    // range draw per existing combatant and creates bidirectional CombatPairs.
    runCombatTransactionBattleAdd(creatureId: number, rolls: number[] = [],
        options: { fault?: 'apply-throw' | 'validate-fail' } = {}): {
            record: CombatTransactionRecord; queue: BattleQueueResult | null; rngCursor: number;
        } {
        type AddValue = {
            actor: BattleActor; occupants: MapCreature[];
            aiStats: Map<number, ReturnType<typeof computePlayerStats>['stats']>;
            result: BattleQueueResult | null;
        };
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const stableBefore = this.combatQueueStableFingerprint();
        let resultForDetail: BattleQueueResult | null = null;
        const result = runCombatTransaction<AddValue>({
            kind: 'battle-queue', action: `add:${creatureId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行旁观者加入队列' };
                if (this.host.alive === false) return { ok: false, reason: '玩家已死亡，不能执行旁观者加入队列' };
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: '目标 AI 不存在' };
                if (!this.host.data.creatures.templates.has(c.templateId))
                    return { ok: false, reason: '目标 AI 模板未解析' };
                if (c.col !== battle.tile.x || c.row !== battle.tile.y ||
                    this.currentHex.col !== battle.tile.x || this.currentHex.row !== battle.tile.y)
                    return { ok: false, reason: '目标 AI 不在当前战斗地块' };
                const actorId = `ai:${c.id}`;
                if (battle.combatants.some((a) => a.id === actorId))
                    return { ok: false, reason: '目标 AI 已在战场中' };
                if ((battle.addQueue ?? []).length > 0 || (battle.removeQueue ?? []).length > 0)
                    return { ok: false, reason: '战场存在未处理加入/移除队列' };
                if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                    return { ok: false, reason: '现有战场 CombatPair 不完整' };
                const occupants = this.ai.at(this.currentHex);
                const aiStats = new Map<number, ReturnType<typeof computePlayerStats>['stats']>();
                for (const occ of occupants) {
                    aiStats.set(occ.id, computePlayerStats(this.host.data, conditionCountMap(occ.conditions)).stats);
                }
                if (!aiStats.has(c.id)) return { ok: false, reason: '目标 AI 不在当前战斗地块占用者中' };
                return { ok: true, value: { actor: this.buildBattleAIActor(c, aiStats.get(c.id)!),
                    occupants, aiStats, result: null } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const c = this.ai.creatures.find((v) => v.id === creatureId)!;
                const queuedBefore = [...(battle.addQueue ?? [])];
                const combatantsBefore = battle.combatants.map((a) => a.id);
                const pairsBefore = battle.pairs.length;
                const factionBefore = { ...(battle.factionCounts ?? battleFactionCounts(battle.combatants)) };
                const orderBefore = battle.orderVerified;
                const allRolls: number[] = [];
                const draw = () => { const v = txRng(); allRolls.push(v); return v; };
                const added = battleAddCreature(battle, value.actor.id);
                if (!added) throw Error('旁观者加入队列未入队');
                const queued = [...(battle.addQueue ?? [])];
                const actorById = new Map(battle.combatants.map((a) => [a.id, a]));
                actorById.set(value.actor.id, value.actor);
                const processed = battleProcessAddQueue(battle,
                    (id) => actorById.get(id) ?? null, draw, this.battleSightResolver(value.occupants, value.aiStats));
                if (processed.added.length !== 1 || processed.added[0] !== value.actor.id)
                    throw Error('ProcessAddQueue 未按队列加入旁观者');
                const queueResult: BattleQueueResult = {
                    kind: 'add', actorId: value.actor.id, creatureId: c.id,
                    tile: { x: battle.tile.x, y: battle.tile.y },
                    queued, queueBefore: queuedBefore, queueAfter: [...(battle.addQueue ?? [])],
                    combatantsBefore, combatantsAfter: battle.combatants.map((a) => a.id),
                    closedRemaining: [],
                    pairsBefore, pairsAfter: battle.pairs.length,
                    pairRangesAdded: processed.pairsAdded.map((p) => ({ us: p.us, them: p.them, range: p.range })),
                    pairsRemoved: [],
                    factionCountsBefore: factionBefore,
                    factionCountsAfter: { ...(battle.factionCounts ?? {}) },
                    orderVerifiedBefore: orderBefore, orderVerifiedAfter: battle.orderVerified,
                    battleClosed: false,
                    rolls: allRolls, draws: allRolls.length, messages: [],
                };
                value.result = queueResult;
                resultForDetail = queueResult;
                this.battleLastQueue = queueResult;
                if (options.fault === 'apply-throw') throw Error('旁观者加入 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '旁观者加入校验失败';
                const q = value.result;
                if (!q) return '旁观者加入未生成队列结果';
                if (JSON.stringify(this.battleLastQueue) !== JSON.stringify(q))
                    return 'battleLastQueue 未写入旁观者加入结果';
                const battle = this.battle;
                if (!battle) return '旁观者加入后战场丢失';
                if (q.kind !== 'add' || q.queued.length !== 1 || q.queued[0] !== q.actorId)
                    return '旁观者加入队列记录非法';
                if (q.queueBefore.length !== 0 || q.queueAfter.length !== 0 ||
                    (battle.addQueue ?? []).length !== 0 || (battle.removeQueue ?? []).length !== 0)
                    return '旁观者加入后队列未清空';
                if (battle.combatants.length !== q.combatantsBefore.length + 1)
                    return '旁观者加入后战斗者数量不一致';
                if (JSON.stringify(battle.combatants.map((a) => a.id)) !== JSON.stringify(q.combatantsAfter))
                    return '旁观者加入后战斗者列表不一致';
                if (!battle.combatants.some((a) => a.id === q.actorId))
                    return '旁观者加入后新战斗者缺失';
                if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                    return '旁观者加入后 CombatPair 数量不一致';
                if (battle.pairs.some((p) => !Number.isFinite(p.range)))
                    return '旁观者加入后 CombatPair 距离无效';
                if (q.pairsBefore + q.combatantsBefore.length * 2 !== q.pairsAfter ||
                    q.pairRangesAdded.length !== q.combatantsBefore.length * 2)
                    return '旁观者加入配对增量不一致';
                if (q.draws !== q.combatantsBefore.length || q.rolls.length !== q.draws ||
                    (rng.snapshot ? rng.snapshot() : 0) !== q.draws)
                    return '旁观者加入随机距离抽签游标不一致';
                if (JSON.stringify(battle.factionCounts ?? {}) !== JSON.stringify(battleFactionCounts(battle.combatants)))
                    return '旁观者加入后阵营计数不一致';
                if (JSON.stringify(q.factionCountsAfter) !== JSON.stringify(battleFactionCounts(battle.combatants)))
                    return '旁观者加入记录阵营计数不一致';
                if (battle.orderVerified !== q.orderVerifiedAfter ||
                    battle.orderVerified !== battle.combatants.every((a) => a.leader != null))
                    return '旁观者加入后行动顺序标记不一致';
                if (this.combatQueueStableFingerprint() !== stableBefore)
                    return '旁观者加入修改了日期/AP/条件/库存/AI/消息等世界状态';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({ queue: value?.result ?? resultForDetail,
                battle: this.battle ? { combatants: this.battle.combatants.map((a) => a.id),
                    pairs: this.battle.pairs.length, factionCounts: { ...(this.battle.factionCounts ?? {}) } } : null }),
            commitReason: '提交 Battle.AddCreature/ProcessAddQueue：旁观者加入现有战场，按现有战斗者逐个抽 FLAT 距离并建立双向 CombatPair、更新阵营计数与领导力顺序；不推进时间/AP/条件',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, queue: result.record.status === 'committed' ? result.value?.result ?? null : null,
            rngCursor: result.rngCursor };
    }

    // Stage 73 Battle.RemoveCreature/ProcessRemoveQueue transaction: removes a
    // combatant from the battle, deletes bidirectional pairs and updates faction
    // counts. Remaining <= 1 closes the battle (CloseBattle) without post-combat
    // condition 376/500 changes; callers that need exit semantics use BattleExit.
    runCombatTransactionBattleRemove(actor: 'player' | number,
        options: { fault?: 'apply-throw' | 'validate-fail' } = {}): {
            record: CombatTransactionRecord; queue: BattleQueueResult | null; rngCursor: number;
        } {
        type RemoveValue = { actorId: string; creatureId: number | null; result: BattleQueueResult | null };
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const stableBefore = this.combatQueueStableFingerprint();
        const blockedBefore = this.blocked ? JSON.parse(JSON.stringify(this.blocked)) as unknown : null;
        let resultForDetail: BattleQueueResult | null = null;
        const result = runCombatTransaction<RemoveValue>({
            kind: 'battle-queue', action: `remove:${actor}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行战斗者离开队列' };
                const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
                if (!battle.combatants.some((a) => a.id === actorId))
                    return { ok: false, reason: `目标 ${actorId} 不在当前战场` };
                if ((battle.addQueue ?? []).length > 0 || (battle.removeQueue ?? []).length > 0)
                    return { ok: false, reason: '战场存在未处理加入/移除队列' };
                if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                    return { ok: false, reason: '现有战场 CombatPair 不完整' };
                if (actorId === 'player' && battle.combatants.length > 2)
                    return { ok: false, reason: '移除玩家后剩余多 AI 敌对战场尚无真实结算，禁止留下无玩家战场' };
                return { ok: true, value: { actorId, creatureId: typeof actor === 'number' ? actor : null, result: null } };
            },
            apply: (value) => {
                const battle = this.battle!;
                const combatantsBefore = battle.combatants.map((a) => a.id);
                const pairsBefore = battle.pairs.length;
                const factionBefore = { ...(battle.factionCounts ?? battleFactionCounts(battle.combatants)) };
                const orderBefore = battle.orderVerified;
                const queuedBefore = [...(battle.removeQueue ?? [])];
                const removedQueued = battleRemoveCreature(battle, value.actorId);
                if (!removedQueued) throw Error('战斗者离开队列未入队');
                const queued = [...(battle.removeQueue ?? [])];
                const processed = battleProcessRemoveQueue(battle);
                if (processed.removed.length !== 1 || processed.removed[0] !== value.actorId)
                    throw Error('ProcessRemoveQueue 未按队列移除战斗者');
                const remaining = battle.combatants.map((a) => a.id);
                const closed = remaining.length <= 1;
                let closedRemaining: string[] = [];
                if (closed) {
                    closedRemaining = [...remaining];
                    for (const actor of battle.combatants) actor.exitBattle = 0;
                    battle.combatants.splice(0, battle.combatants.length);
                    battle.pairs.splice(0, battle.pairs.length);
                    battle.addQueue = [];
                    battle.removeQueue = [];
                    battle.factionCounts = {};
                    this.battle = null;
                    if (this.blocked && this.blocked.kind === 'combat') this.blocked = null;
                    this.battleEntry = null;
                }
                const queueResult: BattleQueueResult = {
                    kind: 'remove', actorId: value.actorId, creatureId: value.creatureId,
                    tile: { x: battle.tile.x, y: battle.tile.y },
                    queued, queueBefore: queuedBefore, queueAfter: [...(battle.removeQueue ?? [])],
                    combatantsBefore, combatantsAfter: closed ? [] : remaining,
                    closedRemaining,
                    pairsBefore, pairsAfter: closed ? 0 : battle.pairs.length,
                    pairRangesAdded: [],
                    pairsRemoved: processed.pairsRemoved.map((p) => ({ us: p.us, them: p.them })),
                    factionCountsBefore: factionBefore,
                    factionCountsAfter: closed ? {} : { ...(battle.factionCounts ?? {}) },
                    orderVerifiedBefore: orderBefore,
                    orderVerifiedAfter: closed ? false : battle.orderVerified,
                    battleClosed: closed,
                    rolls: [], draws: 0, messages: [],
                };
                value.result = queueResult;
                resultForDetail = queueResult;
                this.battleLastQueue = queueResult;
                if (options.fault === 'apply-throw') throw Error('战斗者离开 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '战斗者离开校验失败';
                const q = value.result;
                if (!q) return '战斗者离开未生成队列结果';
                if (JSON.stringify(this.battleLastQueue) !== JSON.stringify(q))
                    return 'battleLastQueue 未写入战斗者离开结果';
                if (q.kind !== 'remove' || q.queued.length !== 1 || q.queued[0] !== q.actorId)
                    return '战斗者离开队列记录非法';
                if (q.queueBefore.length !== 0 || q.queueAfter.length !== 0)
                    return '战斗者离开队列未清空';
                const expectedRemaining = q.battleClosed ? q.closedRemaining.length : q.combatantsAfter.length;
                if (q.combatantsBefore.length !== expectedRemaining + 1)
                    return '战斗者离开后战斗者数量不一致';
                if (q.pairsBefore - q.pairsAfter !== 2 * q.combatantsAfter.length && !q.battleClosed)
                    return '战斗者离开配对移除数量不一致';
                if (q.pairsRemoved.length !== 2 * q.combatantsBefore.length - 2)
                    return '战斗者离开移除配对记录数量不一致';
                if (q.draws !== 0 || q.rolls.length !== 0 || (rng.snapshot ? rng.snapshot() : 0) !== 0)
                    return '战斗者离开不应消耗随机数';
                if (this.combatQueueStableFingerprint() !== stableBefore)
                    return '战斗者离开修改了日期/AP/条件/库存/AI/消息等世界状态';
                if (q.battleClosed) {
                    if (this.battle !== null) return '战斗者离开关闭战场后 Battle 未清空';
                    if (this.battleEntry !== null) return '战斗者离开关闭战场后 battleEntry 未清空';
                    if (this.blocked && this.blocked.kind === 'combat') return '战斗者离开关闭战场后战斗阻断未清空';
                    if (q.combatantsAfter.length !== 0 || q.pairsAfter !== 0)
                        return '战斗者离开关闭战场后仍记录战斗者/配对';
                    if (q.closedRemaining.length !== 1 || q.closedRemaining[0] === q.actorId)
                        return '战斗者离开关闭战场剩余战斗者记录非法';
                } else {
                    const battle = this.battle;
                    if (!battle) return '战斗者离开后仍有战斗者但战场丢失';
                    if (JSON.stringify(battle.combatants.map((a) => a.id)) !== JSON.stringify(q.combatantsAfter))
                        return '战斗者离开后战斗者列表不一致';
                    if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                        return '战斗者离开后 CombatPair 数量不一致';
                    if (battle.pairs.some((p) => p.us === q.actorId || p.them === q.actorId))
                        return '战斗者离开后仍保留其 CombatPair';
                    if ((battle.addQueue ?? []).length !== 0 || (battle.removeQueue ?? []).length !== 0)
                        return '战斗者离开后队列未清空';
                    if (JSON.stringify(battle.factionCounts ?? {}) !== JSON.stringify(battleFactionCounts(battle.combatants)))
                        return '战斗者离开后阵营计数不一致';
                    if (JSON.stringify(q.factionCountsAfter) !== JSON.stringify(battleFactionCounts(battle.combatants)))
                        return '战斗者离开记录阵营计数不一致';
                    if (battle.orderVerified !== q.orderVerifiedAfter)
                        return '战斗者离开后行动顺序标记不一致';
                    if (q.pairsBefore - q.pairsAfter !== 2 * q.combatantsAfter.length)
                        return '战斗者离开后配对增量不一致';
                    if (JSON.stringify(this.blocked ?? null) !== JSON.stringify(blockedBefore))
                        return '战斗者离开未关闭战场却修改了世界阻断';
                }
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({ queue: value?.result ?? resultForDetail,
                battle: this.battle ? { combatants: this.battle.combatants.map((a) => a.id),
                    pairs: this.battle.pairs.length, factionCounts: { ...(this.battle.factionCounts ?? {}) } } : null }),
            commitReason: '提交 Battle.RemoveCreature/ProcessRemoveQueue：删除双向 CombatPair、移除战斗者并更新阵营计数；剩余 <=1 时 CloseBattle 清空战场但不添加 376/500 战后条件',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, queue: result.record.status === 'committed' ? result.value?.result ?? null : null,
            rngCursor: result.rngCursor };
    }

    // Stage 73 DM.UpdateCreatures hostile AI-vs-AI queue audit. Real autonomous
    // AI-vs-AI battle settlement is not complete, so this transaction only
    // reports the hostile queue and refuses/rolls back without creating an
    // unplayable AI-only battle; same-faction tiles are not queued.
    runCombatTransactionHostileQueue(rolls: number[] = [],
        options: { fault?: 'apply-throw' | 'validate-fail' } = {}): {
            record: CombatTransactionRecord; audit: HostileBattleQueueAudit | null; rngCursor: number;
        } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const stableBefore = this.combatQueueStableFingerprint();
        let auditForDetail: HostileBattleQueueAudit | null = null;
        const result = runCombatTransaction<HostileBattleQueueAudit>({
            kind: 'battle-hostile-queue', action: 'hostile-queue', rng,
            capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                const audit = this.hostileQueueAudit();
                auditForDetail = audit;
                if (options.fault === 'validate-fail')
                    return { ok: false, reason: '敌对队列校验失败', detail: { audit } };
                if (audit.entries.length > 0)
                    return { ok: false,
                        reason: `AI 敌对队列自动战斗尚未完成真实结算（DM.UpdateCreatures）：检测到 ${audit.count} 个敌对同格地块，已安全阻断`,
                        detail: { audit } };
                return { ok: true, value: audit };
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '敌对队列校验失败';
                if (value.entries.length !== 0) return '存在敌对队列却未阻断';
                if (this.combatQueueStableFingerprint() !== stableBefore)
                    return '敌对队列审计修改了世界状态';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({ audit: value ?? auditForDetail }),
            readOnlyReason: '无敌对同格队列：只读审计不创建 Battle、不消耗随机数',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, audit: auditForDetail ?? result.value ?? null,
            rngCursor: result.rngCursor };
    }

    // Stage 19 minimal AI equipment transaction: generate the template's real
    // starting treasure into a private AI InventorySystem, run AICreature.TakeItem
    // and EquipBestWeapon, and commit only the serializable AI equipment state.
    runCombatTransactionAIEquipment(creatureId: number, rolls: number[] = [],
        options: { pairRange?: number | null; fault?: 'apply-throw' | 'validate-fail'; data?: GameData } = {}): {
        record: CombatTransactionRecord; equipment: AIEquipmentState | null; rngCursor: number; rollTrace: LootRollTrace[];
    } {
        const data = options.data ?? this.host.data;
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const coreBefore = this.combatCoreFingerprint();
        const playerInvBefore = JSON.stringify(this.host.inv.snapshot());
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const playerConditionsBefore = JSON.stringify([...this.host.conditions.entries()]
            .filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]));
        const dateBefore = JSON.stringify(this.host.date);
        type EquipmentValue = {
            creatureId: number; templateId: number; equipment: AIEquipmentState | null;
            rollsConsumed: number; issues: AIEquipmentIssue[]; rollTrace: LootRollTrace[];
        };
        const result = runCombatTransaction<EquipmentValue>({
            kind: 'battle-equipment', action: `ai-equipment:${creatureId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: '目标 AI 不存在' };
                if (c.equipment != null || !c.startingTreasureUnresolved)
                    return { ok: false, reason: '目标 AI 已实例化装备，阶段十九不重复生成' };
                if (this.battle)
                    return { ok: false, reason: '战斗已创建；AI 装备实例化必须在战斗前完成' };
                if (this.blocked)
                    return { ok: false, reason: '当前存在未结算世界事件，禁止 AI 装备实例化' };
                const validation = validateAIEquipmentTemplate(data, c.templateId);
                if (!validation.ok) {
                    return { ok: false, reason: validation.reason,
                        detail: { creatureId, templateId: c.templateId, issues: validation.issues } };
                }
                return { ok: true, value: { creatureId, templateId: c.templateId,
                    equipment: null, rollsConsumed: 0, issues: [], rollTrace: [] } };
            },
            apply: (value, txRng) => {
                const c = this.ai.creatures.find((v) => v.id === creatureId)!;
                const outcome = instantiateAIEquipment(data, {
                    creatureId: c.id, templateId: c.templateId, conditions: [...c.conditions],
                    roll: txRng, pairRange: options.pairRange ?? null,
                });
                if (!outcome.ok) {
                    value.issues = outcome.issues;
                    throw Error(outcome.reason);
                }
                const dropped = this.adoptAIEquipmentDrops(c, outcome.dropped, outcome.droppedRoots);
                if (!dropped.ok) throw Error(dropped.reason);
                value.equipment = outcome.state;
                value.rollsConsumed = outcome.rollsConsumed;
                value.rollTrace = outcome.rollTrace;
                value.issues = [];
                c.equipment = outcome.state;
                c.startingTreasureUnresolved = false;
                c.equipmentUnresolved = false;
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return '目标 AI 不存在';
                if (!c.equipment) return 'AI 装备未写入世界状态';
                if (c.startingTreasureUnresolved || c.equipmentUnresolved)
                    return 'AI 装备未标记为已实例化';
                if (!value.equipment) return '事务结果缺少 AI 装备状态';
                if (value.rollTrace.length !== value.rollsConsumed ||
                    value.rollTrace.some((entry, index) => entry.seq !== index))
                    return 'AI 装备抽签 trace 数量/序号与事务 RNG 不一致';
                const errors = validateAIInventoryPlain(value.equipment.inventory, data);
                if (errors.length > 0) return `AI 私有库存不变量失败: ${errors.join('; ')}`;
                if (value.equipment.attackModes.length === 0) return 'AI 攻击模式为空';
                const equipped = value.equipment.attackModes[value.equipment.currentAttackModeIndex];
                if (!equipped || !value.equipment.equippedAttackMode) return '当前攻击模式索引无效';
                if (JSON.stringify(this.host.inv.snapshot()) !== playerInvBefore)
                    return '玩家库存被 AI 装备事务修改';
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore)
                    return '玩家伤口被 AI 装备事务修改';
                if (JSON.stringify([...this.host.conditions.entries()]
                    .filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0])) !== playerConditionsBefore)
                    return '玩家条件被 AI 装备事务修改';
                if (JSON.stringify(this.host.date) !== dateBefore)
                    return '日期被 AI 装备事务修改';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                creatureId,
                templateId: value?.templateId ?? this.ai.creatures.find((v) => v.id === creatureId)?.templateId ?? null,
                rollsConsumed: value?.rollsConsumed ?? null,
                rollTrace: value?.rollTrace ?? [],
                issues: value?.issues ?? [],
                itemsCreated: value?.equipment ? value.equipment.inventory.items.length : 0,
                currentAttackMode: value?.equipment?.equippedAttackMode ? {
                    modeId: value.equipment.equippedAttackMode.modeId,
                    name: value.equipment.equippedAttackMode.name,
                    itemUid: value.equipment.equippedAttackMode.itemUid,
                    totalDamage: value.equipment.equippedAttackMode.totalDamage,
                } : null,
                equipBestWeapon: value?.equipment?.equipBestWeapon ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交 AI 私有装备实例化最小事务：真实 ItemInstance/容器/槽位/充能/耐久与 EquipBestWeapon；条件效果、叠加、护甲与战斗结算仍延后',
        });
        this.recordCombatTransaction(result.record);
        const c = this.ai.creatures.find((v) => v.id === creatureId);
        const trace = (result.record.detail as { rollTrace?: LootRollTrace[] } | undefined)?.rollTrace ?? [];
        return { record: result.record, equipment: c?.equipment ?? null, rngCursor: result.rngCursor, rollTrace: trace };
    }

    // Stage 20 AI GetBattleMove2 selection transaction: single AI / single player,
    // resolved stage-19 melee equipment and known opponent mode only. Commits the
    // selected move/order/activity/lastFail state and every RNG draw; it never
    // executes the move, advances time/AP, applies wounds or settles combat.
    runCombatTransactionAISelection(creatureId: number, rolls: number[] = [],
        options: { fault?: 'apply-throw' | 'validate-fail'; overrides?: AISelectionOverrides } = {}): {
            record: CombatTransactionRecord; selection: AISelectionResult | null; rngCursor: number;
        } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const dateBefore = JSON.stringify(this.host.date);
        const playerInvBefore = JSON.stringify(this.host.inv.snapshot());
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const playerConditionsBefore = JSON.stringify([...this.host.conditions.entries()]
            .filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]));
        const turnsBefore = this.turns;
        const movesLeftBefore = this.movesLeft;
        const battleRoundsBefore = this.battle?.roundsResolved ?? null;
        let attemptDraws: AISelectionDraw[] = [];
        let attemptedSelection: AISelectionResult | null = null;
        let beforeCreature: {
            conditions: number[]; movesLeft: number; equipment: string | null;
            activity: string; lastFail: { x: number; y: number } | null; lastFailTimer: number;
            asleep: boolean; sleepDebt: number; hoursSlept: number; conditionStartMs: Record<number, number>;
        } | null = null;
        let beforeActor: { conditions: number[]; asleep: boolean; alive: boolean; modeId: number | null;
            modeType: number | null; modeRange: number | null; modeItemUid: number | null; equipped: boolean } | null = null;
        let beforeAllAi: Record<number, {
            conditions: number[]; movesLeft: number; equipment: string | null; activity: string;
            lastFail: { x: number; y: number } | null; lastFailTimer: number;
            factionRep: [number, number][];
        }> | null = null;
        const buildContext = (c: MapCreature, rngFn: () => number) => {
            const battle = this.battle!;
            const actorId = `ai:${c.id}`;
            const factionReps: Record<number, number> = {};
            for (const [faction, value] of c.factionRep) factionReps[faction] = value;
            const factionRepMaps: Record<number, Map<number, number>> = {};
            for (const cc of this.ai.creatures) factionRepMaps[cc.id] = cc.factionRep;
            return {
                data: this.host.data, battle, actorId, creature: c, equipment: c.equipment!,
                factionRep: c.factionRep.get(0) ?? (c.conditions.includes(151) ? 0 : -100),
                factionReps, factionRepMaps, baseFactions: this.host.data.creatures.baseFactions,
                tileLight: this.currentHex.type.lightLevels[this.timeOfDay] ?? 0,
                moves: this.host.data.battleMoves, overrides: options.overrides, rng: rngFn,
                nowMs: this.host.gameNowMs?.() ?? 0,
            };
        };
        const result = runCombatTransaction<{ selection: AISelectionResult | null; draws: AISelectionDraw[] }>({
            kind: 'battle-ai-selection', action: `ai-selection:${creatureId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: '目标 AI 不存在' };
                if (!this.battle) return { ok: false, reason: '战场尚未创建，不能执行 AI 选招' };
                if (this.host.alive === false) return { ok: false, reason: '玩家已死亡，AI 选招与战斗结算尚未支持' };
                if (c.equipment == null || c.equipmentUnresolved || c.startingTreasureUnresolved) {
                    return { ok: false, reason: 'AI 初始 treasure、装备与 EquipBestWeapon 尚未可靠实例化' };
                }
                const context = buildContext(c, () => 0.5);
                const pre = validateAISelectionContext(context);
                if (!pre.ok) return { ok: false, reason: pre.reason };
                const actorId = `ai:${c.id}`;
                const actor = this.battle.combatants.find((a) => a.id === actorId)!;
                beforeCreature = {
                    conditions: [...c.conditions], movesLeft: c.movesLeft,
                    equipment: JSON.stringify(c.equipment), activity: c.activity,
                    lastFail: c.lastFail ? { ...c.lastFail } : null, lastFailTimer: c.lastFailTimer,
                    asleep: c.asleep, sleepDebt: c.sleepDebt, hoursSlept: c.hoursSlept,
                    conditionStartMs: { ...c.conditionStartMs },
                };
                beforeActor = {
                    conditions: [...actor.conditions], asleep: actor.asleep, alive: actor.alive,
                    modeId: actor.modeId, modeType: actor.modeType, modeRange: actor.modeRange,
                    modeItemUid: actor.modeItemUid, equipped: actor.equipped,
                };
                beforeAllAi = {};
                for (const cc of this.ai.creatures) {
                    beforeAllAi[cc.id] = {
                        conditions: [...cc.conditions], movesLeft: cc.movesLeft,
                        equipment: JSON.stringify(cc.equipment), activity: cc.activity,
                        lastFail: cc.lastFail ? { ...cc.lastFail } : null, lastFailTimer: cc.lastFailTimer,
                        factionRep: [...cc.factionRep.entries()].sort((a, b) => a[0] - b[0]),
                    };
                }
                return { ok: true, value: { selection: null, draws: [] } };
            },
            apply: (value, txRng) => {
                const c = this.ai.creatures.find((v) => v.id === creatureId)!;
                const actor = this.battle!.combatants.find((a) => a.id === `ai:${c.id}`)!;
                const pair = this.battle!.pairs.find((p) => p.us === actor.id && p.them === 'player') ??
                    this.battle!.pairs.find((p) => p.us === actor.id);
                const equip = this.reequipAIForSelection(c, pair ? pair.range : null);
                if (!equip.ok) throw Error(equip.reason);
                this.syncBattleActorFromCreature(actor, c);
                const outcome = selectAIMove(buildContext(c, txRng));
                attemptDraws = outcome.ok ? outcome.selection.draws : outcome.draws;
                value.draws = attemptDraws;
                if (!outcome.ok) throw Error(outcome.reason);
                const selection = outcome.selection;
                attemptedSelection = selection;
                value.selection = selection;
                this.battleLastAISelection = selection;
                actor.moveId = selection.moveId;
                actor.targetId = selection.targetId;
                actor.order = selection.moveOrder;
                c.activity = selection.activity;
                if (selection.lastFailUpdated) {
                    c.lastFail = { x: this.currentHex.col, y: this.currentHex.row };
                    c.lastFailTimer = 2;
                }
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                const selection = value.selection;
                if (!selection) return 'AI 选招事务未生成选择结果';
                if (!this.battle) return 'AI 选招后战场丢失';
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return 'AI 选招后目标 AI 不存在';
                const actor = this.battle.combatants.find((a) => a.id === selection.actorId);
                if (!actor) return 'AI 选招后 BattleActor 不存在';
                if (actor.moveId !== selection.moveId || actor.targetId !== selection.targetId ||
                    actor.order !== selection.moveOrder) return 'AI BattleActor 选招字段未同步';
                if (JSON.stringify(this.battleLastAISelection) !== JSON.stringify(selection))
                    return 'battleLastAISelection 未写入';
                if (c.activity !== selection.activity) return 'AI activity 未按选招结果同步';
                if (selection.lastFailUpdated) {
                    if (!c.lastFail || c.lastFail.x !== this.currentHex.col || c.lastFail.y !== this.currentHex.row ||
                        c.lastFailTimer !== 2) return 'AI lastFail/lastFailTimer 未同步';
                } else if (beforeCreature && (JSON.stringify(c.lastFail) !== JSON.stringify(beforeCreature.lastFail) ||
                    c.lastFailTimer !== beforeCreature.lastFailTimer)) {
                    return 'AI 未进入 forward 分支却修改了 lastFail';
                }
                const condition151 = c.conditions.includes(151);
                if (beforeCreature) {
                    if (selection.sleep) {
                        const expectedConditions = beforeCreature.conditions.filter((id) =>
                            !(selection.sleep!.removedCondition18 && id === 18));
                        if (JSON.stringify(c.conditions) !== JSON.stringify(expectedConditions))
                            return 'AI 选招睡眠唤醒后的条件与 Asleep setter 不一致';
                        if (c.asleep !== !selection.sleep.woke)
                            return 'AI 选招睡眠唤醒状态与 Asleep setter 不一致';
                        if (c.sleepDebt !== beforeCreature.sleepDebt || c.hoursSlept !== beforeCreature.hoursSlept)
                            return 'AI 选招修改了睡眠债务或已睡小时';
                        if (selection.sleep.woke) {
                            if (selection.sleep.removedCondition18) {
                                if (c.movesLeft !== selection.sleep.movesLeftAfter)
                                    return 'AI 选招唤醒后移动力未按 Asleep setter 恢复';
                                if (c.conditionStartMs[18] !== undefined)
                                    return 'AI 选招唤醒后条件 18 起始时间未清除';
                            } else if (c.movesLeft !== beforeCreature.movesLeft) {
                                return 'AI 选招未移除条件 18 却修改了移动力';
                            }
                        } else {
                            if (c.movesLeft !== 0) return 'AI 选招 Unconscious 未清零移动力';
                            if (!c.conditions.includes(18)) return 'AI 选招 Unconscious 缺少条件 18';
                        }
                    } else {
                        if (JSON.stringify(c.conditions) !== JSON.stringify(beforeCreature.conditions))
                            return 'AI 选招修改了条件';
                        if (c.movesLeft !== beforeCreature.movesLeft) return 'AI 选招修改了移动力';
                        if (c.asleep !== beforeCreature.asleep) return 'AI 选招修改了睡眠状态';
                        if (c.sleepDebt !== beforeCreature.sleepDebt || c.hoursSlept !== beforeCreature.hoursSlept)
                            return 'AI 选招修改了睡眠债务或已睡小时';
                    }
                    if (!condition151 && JSON.stringify(c.equipment) !== beforeCreature.equipment)
                        return 'AI 选招修改了装备状态';
                    if (condition151) {
                        if (!c.equipment) return 'AI 选招丢失装备状态';
                        const invErrors = validateAIInventoryPlain(c.equipment.inventory, this.host.data);
                        if (invErrors.length > 0) return `AI 选招后装备库存非法: ${invErrors[0]}`;
                    }
                }
                if (beforeActor) {
                    if (actor.alive !== beforeActor.alive)
                        return 'AI 选招修改了 BattleActor 存活状态';
                    if (selection.sleep) {
                        if (JSON.stringify(actor.conditions) !== JSON.stringify(c.conditions) ||
                            actor.asleep !== c.asleep || actor.movesLeft !== c.movesLeft)
                            return 'AI BattleActor 未同步睡眠唤醒状态';
                    } else if (JSON.stringify(actor.conditions) !== JSON.stringify(beforeActor.conditions) ||
                        actor.asleep !== beforeActor.asleep)
                        return 'AI 选招修改了 BattleActor 非选招字段';
                    if (!condition151 && (actor.modeId !== beforeActor.modeId || actor.modeType !== beforeActor.modeType ||
                        actor.modeRange !== beforeActor.modeRange || actor.modeItemUid !== beforeActor.modeItemUid ||
                        actor.equipped !== beforeActor.equipped))
                        return 'AI 选招修改了 BattleActor 非选招字段';
                    if (condition151) {
                        const em = c.equipment?.equippedAttackMode;
                        if (!em || actor.modeId !== em.modeId || actor.modeType !== em.type ||
                            actor.modeRange !== em.range || actor.modeItemUid !== em.itemUid || !actor.equipped)
                            return 'AI 选招后 BattleActor 模式未同步 EquipBestWeapon';
                    }
                }
                if (beforeAllAi) {
                    const exchanges = new Map(selection.sameFactionExchanges.map((e) => [e.opponentId, e]));
                    for (const [id, before] of Object.entries(beforeAllAi)) {
                        const cc = this.ai.creatures.find((v) => v.id === Number(id));
                        if (!cc) return `AI 选招移除了生物 ${id}`;
                        const actualRep = JSON.stringify([...cc.factionRep.entries()].sort((a, b) => a[0] - b[0]));
                        if (cc.id === creatureId) {
                            if (actualRep !== JSON.stringify(before.factionRep))
                                return 'AI 选招修改了行动者自身阵营声望';
                            continue;
                        }
                        if (JSON.stringify(cc.conditions) !== JSON.stringify(before.conditions) ||
                            cc.movesLeft !== before.movesLeft ||
                            JSON.stringify(cc.equipment) !== before.equipment ||
                            cc.activity !== before.activity ||
                            JSON.stringify(cc.lastFail) !== JSON.stringify(before.lastFail) ||
                            cc.lastFailTimer !== before.lastFailTimer)
                            return `AI 选招修改了非行动者 AI ${id} 的状态`;
                        const exchange = exchanges.get(`ai:${id}`);
                        if (exchange) {
                            const beforeRecord = Object.fromEntries(before.factionRep.map(([f, v]) => [String(f), v]));
                            for (const [key, value] of Object.entries(exchange.opponentFactionRepBefore)) {
                                if (beforeRecord[key] !== value)
                                    return `同阵营信息交换 ${id} 交换前声望记录不一致`;
                            }
                            const afterRecord = Object.fromEntries([...cc.factionRep.entries()].map(([f, v]) => [String(f), v]));
                            for (const [key, value] of Object.entries(exchange.opponentFactionRepAfter)) {
                                if (afterRecord[key] !== value)
                                    return `同阵营信息交换 ${id} 交换后声望未同步`;
                            }
                        } else if (actualRep !== JSON.stringify(before.factionRep)) {
                            return `AI 选招在未声明交换时修改了 AI ${id} 的阵营声望`;
                        }
                    }
                    for (const exchange of selection.sameFactionExchanges) {
                        if (!exchange.opponentId.startsWith('ai:') || !beforeAllAi[Number(exchange.opponentId.slice(3))])
                            return `同阵营信息交换目标 ${exchange.opponentId} 不是战斗中的真实 AI`;
                    }
                }
                if (!selection.targets.some((t) => t.opponentId === selection.targetId && t.selected))
                    return 'AI 选招目标标记与 targetId 不一致';
                if (JSON.stringify(this.host.date) !== dateBefore) return 'AI 选招修改了日期';
                if (JSON.stringify(this.host.inv.snapshot()) !== playerInvBefore) return 'AI 选招修改了玩家库存';
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore) return 'AI 选招修改了玩家伤口';
                if (JSON.stringify([...this.host.conditions.entries()]
                    .filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0])) !== playerConditionsBefore)
                    return 'AI 选招修改了玩家条件';
                if (this.turns !== turnsBefore || this.movesLeft !== movesLeftBefore)
                    return 'AI 选招推进了时间或 AP';
                if ((this.battle.roundsResolved ?? null) !== battleRoundsBefore)
                    return 'AI 选招推进了战斗回合';
                if (selection.draws.length !== value.draws.length)
                    return 'AI 选招抽签记录数量不一致';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: () => ({
                selection: attemptedSelection,
                draws: attemptDraws,
                rngCursor: rng.snapshot?.() ?? null,
                coreUnchanged: false,
                committedSelection: attemptedSelection ? {
                    moveId: attemptedSelection.moveId, group: attemptedSelection.group,
                    order: attemptedSelection.moveOrder, pairRange: attemptedSelection.pairRange,
                    moraleSituHidden: attemptedSelection.moraleSituHidden,
                } : null,
            }),
            commitReason: '提交 AI GetBattleMove2 最小选招：单一 AI/单一玩家、已知近战装备与模式、fChance/fPriority/fOrder/range/视野/士气/阵营关系与抽签记录；不执行攻击、不推进时间/AP/伤口/掉落',
        });
        this.recordCombatTransaction(result.record);
        return {
            record: result.record,
            selection: result.record.status === 'committed' ? result.value?.selection ?? null : null,
            rngCursor: result.rngCursor,
        };
    }

    // Stage 21 Battle.HandleCombatResponse exchange orchestration: single player /
    // single AI, confirmed leader, non-tie m_fOrder, AI GetBattleMove2 selection
    // and both actions inside one transaction with one RNG stream. Inner action
    // transactions run with suppressed records and restore their own snapshot on
    // failure; the outer transaction owns the single commit/rollback boundary.
    // Read-only capability check shared by real response preflight and retreat
    // landing validation: distinguishes battle modeling from exchange support.
    private battleExchangeCapabilityIssue(battle: BattleState | null): string | null {
        if (!battle) return '战场尚未创建，不能执行行动交换';
        if (battle.combatants.length !== 2 || battle.pairs.length !== 2)
            return '阶段二十一仅支持单一 AI 与单一玩家的行动交换';
        const player = battle.combatants.find((a) => a.id === 'player');
        const ai = battle.combatants.find((a) => a.id.startsWith('ai:'));
        if (!player || !ai || ai.creatureId == null)
            return '行动交换的战斗者配对未解析';
        if (!battle.orderVerified || player.leader == null || ai.leader == null)
            return 'leader 未确认（leader-unverified），不能执行行动交换';
        if (this.host.alive === false) return '玩家已死亡，行动交换尚未支持';
        if (this.asleep) return '玩家睡眠中，行动交换尚未支持';
        const c = this.ai.creatures.find((v) => v.id === ai.creatureId);
        if (!c) return 'AI 生物不存在';
        if (c.equipment == null || c.equipmentUnresolved || c.startingTreasureUnresolved)
            return 'AI 初始 treasure、装备与 EquipBestWeapon 尚未可靠实例化';
        const unknownPlayer = [...this.host.conditions].filter(([, n]) => n > 0)
            .map(([id]) => id).find((id) => !this.host.data.conditions.has(id));
        if (unknownPlayer != null) return `玩家存在未定义条件 ${unknownPlayer}，战斗交换尚未支持`;
        const unknownAi = c.conditions.find((id) => !this.host.data.conditions.has(id));
        if (unknownAi != null) return `AI 存在未定义条件 ${unknownAi}，战斗交换尚未支持`;
        const pair = battle.pairs.find((p) => p.us === 'player' && p.them === ai.id);
        const inverse = battle.pairs.find((p) => p.us === ai.id && p.them === 'player');
        if (!pair || !inverse) return '玩家与 AI 的双向 CombatPair 不存在';
        if (pair.usSpotted == null || pair.themSpotted == null)
            return 'CombatPair 视野标志未解析';
        return null;
    }

    private combatExchangePreflight(playerMoveId: string, overrides: AISelectionOverrides | undefined,
        rngFn: () => number): { ok: true } | { ok: false; reason: string; detail?: Record<string, unknown> } {
        const battle = this.battle;
        if (!battle) return { ok: false, reason: '战场尚未创建，不能执行行动交换' };
        const capability = this.battleExchangeCapabilityIssue(battle);
        if (capability) return { ok: false, reason: capability };
        const player = battle.combatants.find((a) => a.id === 'player')!;
        const ai = battle.combatants.find((a) => a.id.startsWith('ai:'))!;
        const c = this.ai.creatures.find((v) => v.id === ai.creatureId)!;
        const move = this.host.data.battleMoves.find((m) => m.id === playerMoveId);
        if (!move) return { ok: false, reason: '玩家行动 XML 未定义' };
        if (!isSupportedPlayerMove(playerMoveId))
            return { ok: false, reason: `阶段二十一交换仅结算玩家行动 ${SUPPORTED_PLAYER_MOVE_IDS.join('/')}，行动 ${playerMoveId} 未启用` };
        if (!Number.isFinite(move.order))
            return { ok: false, reason: `玩家行动 ${playerMoveId} 的 fOrder 无效` };
        const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
        const effectivePair = effectiveBattle.pairs.find((p) => p.us === 'player' && p.them === ai.id)!;
        const aiContext = {
            data: this.host.data, battle: effectiveBattle, actorId: `ai:${c.id}`, creature: c, equipment: c.equipment!,
            factionRep: c.factionRep.get(0) ?? (c.conditions.includes(151) ? 0 : -100),
            tileLight: this.currentHex.type.lightLevels[this.timeOfDay] ?? 0,
            moves: this.host.data.battleMoves, overrides, rng: rngFn,
            nowMs: this.host.gameNowMs?.() ?? 0,
        };
        const aiPre = validateAISelectionContext(aiContext);
        if (!aiPre.ok) return { ok: false, reason: aiPre.reason };
        const playerClone: BattleActor = { ...player, conditions: [...player.conditions] };
        const aiClone: BattleActor = { ...ai, conditions: [...ai.conditions] };
        this.syncBattlePlayerActor(playerClone);
        this.syncBattleActorFromCreature(aiClone, c);
        const pairClone = { ...effectivePair };
        const availabilityBattle: BattleState = {
            ...effectiveBattle,
            combatants: effectiveBattle.combatants.map((a) => a.id === playerClone.id ? playerClone :
                a.id === aiClone.id ? aiClone : a),
            pairs: effectiveBattle.pairs.map((p) => p === effectivePair ? pairClone : p),
        };
        const availability = checkBattleMoveAvailability(availabilityBattle, pairClone, move);
        if (availability.status !== 'available')
            return { ok: false, reason: `玩家行动不可用: ${availability.reason}`, detail: { availability } };
        return { ok: true };
    }

    runCombatTransactionExchange(playerMoveId: string, rolls: RollInput = [],
        options: { fault?: string; overrides?: AISelectionOverrides;
            suppressRecord?: boolean } = {}): {
            record: CombatTransactionRecord; result: BattleExchangeResult | null; rngCursor: number;
        } {
        type ExchangeValue = { result: BattleExchangeResult | null };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        const dateBefore = JSON.stringify(this.host.date);
        const turnsBefore = this.turns;
        const movesLeftBefore = this.movesLeft;
        const roundsBefore = this.battle?.roundsResolved ?? null;
        const txLogBefore = this.combatTransactions.length;
        const playerSleepBefore = this.sleepDebt;
        const aiSleepBefore = this.ai.creatures.map((c) => ({ id: c.id, sleepDebt: c.sleepDebt }));
        const playerKindFor = (id: string): 'battle-movement' | 'battle-attack' | 'battle-exit' =>
            id === '90.104' || id === '90.7' ? 'battle-exit' :
                isSupportedMovementMove(id) ? 'battle-movement' : 'battle-attack';
        let selectionForDetail: AISelectionResult | null = null;
        let actionsForDetail: BattleExchangeAction[] = [];
        let resultForDetail: BattleExchangeResult | null = null;
        const buildAIContext = (c: MapCreature, rngFn: () => number) => {
            const battle = this.battle!;
            return {
                data: this.host.data, battle, actorId: `ai:${c.id}`, creature: c, equipment: c.equipment!,
                factionRep: c.factionRep.get(0) ?? (c.conditions.includes(151) ? 0 : -100),
                tileLight: this.currentHex.type.lightLevels[this.timeOfDay] ?? 0,
                moves: this.host.data.battleMoves, overrides: options.overrides, rng: rngFn,
                nowMs: this.host.gameNowMs?.() ?? 0,
            };
        };
        const result = runCombatTransaction<ExchangeValue>({
            kind: 'battle-exchange', action: `exchange:${playerMoveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const pre = this.combatExchangePreflight(playerMoveId, options.overrides, () => 0.5);
                return pre.ok ? { ok: true, value: { result: null } } : pre;
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                this.syncBattlePairSight(battle);
                const player = battle.combatants.find((a) => a.id === 'player')!;
                const ai = battle.combatants.find((a) => a.id.startsWith('ai:'))!;
                const c = this.ai.creatures.find((v) => v.id === ai.creatureId)!;
                const playerMove = this.host.data.battleMoves.find((m) => m.id === playerMoveId)!;
                const aiPair = battle.pairs.find((p) => p.us === ai.id && p.them === 'player') ??
                    battle.pairs.find((p) => p.us === ai.id);
                const equip = this.reequipAIForSelection(c, aiPair ? aiPair.range : null);
                if (!equip.ok) throw Error(equip.reason);
                this.syncBattleActorFromCreature(ai, c);
                const selectionOutcome = selectAIMove(buildAIContext(c, txRng));
                if (!selectionOutcome.ok) throw Error(selectionOutcome.reason);
                const selection = selectionOutcome.selection;
                selectionForDetail = selection;
                const aiNoAction = selection.moveId === null;
                if (!aiNoAction && !isSupportedAIMove(selection.moveId!))
                    throw Error(`AI 选招 ${selection.moveId} 在阶段二十四交换中尚未结算`);
                const playerOrder = playerMove.order;
                const aiOrder = selection.moveOrder;
                let orderTie: BattleExchangeResult['orderTie'] = undefined;
                if (Math.abs(playerOrder - aiOrder) <= 1e-9) {
                    // Battle.HandleCombatResponse sorts vCombatants with sortOn("m_fOrder").
                    // The player and AI are already sorted by leader in battle.combatants;
                    // keep that reproducible order for equal fOrder values.
                    const ranks = new Map(battle.combatants.map((actor, index) => [actor.id, index]));
                    const tieOrder = ['player', ai.id].sort((a, b) => ranks.get(a)! - ranks.get(b)!);
                    orderTie = { actors: ['player', ai.id], resolvedBy: 'combatant-order', order: tieOrder };
                }
                this.battleLastAISelection = selection;
                ai.moveId = selection.moveId;
                ai.targetId = selection.targetId;
                ai.order = selection.moveOrder;
                ai.moveLastId = null;
                ai.targetLastId = null;
                player.moveLastId = null;
                player.targetLastId = null;
                c.activity = selection.activity;
                if (selection.lastFailUpdated) {
                    c.lastFail = { x: this.currentHex.col, y: this.currentHex.row };
                    c.lastFailTimer = 2;
                }
                player.moveId = playerMoveId;
                player.targetId = ai.id;
                player.order = playerOrder;
                const tieRank = orderTie ? new Map(orderTie.order.map((id, index) => [id, index])) : null;
                type ExchangeEntry = { actorId: string; moveId: string; order: number; kind: BattleExchangeAction['kind'] };
                const entries: ExchangeEntry[] = [
                    { actorId: 'player', moveId: playerMoveId, order: playerOrder, kind: playerKindFor(playerMoveId) },
                ];
                if (!aiNoAction && selection.moveId != null) {
                    entries.push({ actorId: ai.id, moveId: selection.moveId, order: aiOrder,
                        kind: selection.moveId === '90.33' || selection.moveId === '90.47' ||
                            selection.moveId === '90.39' || selection.moveId === '90.46' || selection.moveId === '90.41'
                            ? 'battle-ai-attack' : 'battle-movement' });
                }
                entries.sort((a, b) => a.order - b.order ||
                    (tieRank ? tieRank.get(a.actorId)! - tieRank.get(b.actorId)! : 0));
                const actions: BattleExchangeAction[] = [];
                const execute = (entry: ExchangeEntry, index: number): BattleExchangeAction => {
                    let record: CombatTransactionRecord;
                    let movement: BattleLastMovement | null = null;
                    let exchange: BattleLastExchange | null = null;
                    let aiAttack: BattleLastAIAttack | null = null;
                    let exit: BattleLastExit | null = null;
                    let aiDeath: BattleAIDeathSettlement | null = null;
                    let playerDeath: BattlePlayerDeathSettlement | null = null;
                    if (entry.actorId === 'player') {
                        if (entry.kind === 'battle-movement') {
                            const r = this.runCombatTransactionMovement('player', entry.moveId, rng,
                                { suppressRecord: true, opponentMoveId: selection.moveId ?? undefined, skipAvailabilityCheck: true });
                            record = r.record;
                            movement = r.movement;
                        } else if (entry.kind === 'battle-exit') {
                            const r = this.runCombatTransactionBattleExit('player', entry.moveId, rng,
                                { suppressRecord: true, skipAvailabilityCheck: true });
                            record = r.record;
                            exit = r.exit;
                        } else {
                            const r = this.runCombatTransactionPlayerAttack('player', entry.moveId, rng,
                                { suppressRecord: true, suppressEmit: true, skipAvailabilityCheck: true,
                                    fault: options.fault === 'drop-fail' ? 'drop-fail' : undefined });
                            record = r.record;
                            exchange = r.exchange;
                            aiDeath = r.aiDeath ?? null;
                        }
                    } else if (entry.kind === 'battle-movement') {
                        const r = this.runCombatTransactionMovement(c.id, entry.moveId, rng,
                            { suppressRecord: true, opponentMoveId: playerMoveId, skipAvailabilityCheck: true });
                        record = r.record;
                        movement = r.movement;
                    } else {
                        const r = this.runCombatTransactionAIAttack(c.id, entry.moveId, rng,
                            { suppressRecord: true, skipAvailabilityCheck: true,
                                fault: options.fault === 'save-delete-fail' ? 'save-delete-fail' : undefined });
                        record = r.record;
                        aiAttack = r.exchange;
                        playerDeath = r.playerDeath ?? null;
                    }
                    if (record.status !== 'committed')
                        throw Error(`${entry.actorId} 行动 ${entry.moveId} 失败: ${record.reason}`);
                    const actionMessages = movement?.messages ?? exit?.messages ??
                        aiAttack?.messages ?? exchange?.messages ?? [];
                    const action: BattleExchangeAction = {
                        actorId: entry.actorId, moveId: entry.moveId, order: entry.order, orderIndex: index,
                        kind: record.kind as BattleExchangeAction['kind'], status: record.status,
                        reason: record.reason, rngDraws: record.rngDraws, rngCursor: record.rngCursor,
                        movement, exchange, aiAttack, exit,
                        ...(aiDeath ? { aiDeath } : {}), ...(playerDeath ? { playerDeath } : {}),
                        messages: actionMessages.map((m) => ({ ...m })),
                    };
                    actions.push(action);
                    return action;
                };
                const first = execute(entries[0], 0);
                const secondEntry = entries[1];
                const skipped: BattleExchangeSkipped[] = [];
                let second: BattleExchangeAction | null = null;
                let skipReason: string | null = null;
                if (first.playerDeath || this.host.alive === false || this.host.gameOver) {
                    skipReason = '玩家已死亡，跳过剩余动作';
                } else if (this.battle === null) {
                    skipReason = '战场已关闭，跳过剩余动作';
                } else if (secondEntry) {
                    const actorAlive = this.battle.combatants.some((a) => a.id === secondEntry.actorId);
                    const creatureAlive = secondEntry.actorId === 'player' ||
                        this.ai.creatures.some((v) => `ai:${v.id}` === secondEntry.actorId);
                    if (!actorAlive || !creatureAlive) skipReason = '行动者已死亡或移除，跳过剩余动作';
                }
                if (aiNoAction) {
                    skipped.push({ actorId: ai.id, moveId: null, order: aiOrder, orderIndex: 1,
                        reason: (selection.noAction?.reason ?? 'AI 无可用动作') +
                            (skipReason ? `；${skipReason}` : ''),
                        noAction: true, conditions: selection.noAction?.conditions ?? [...c.conditions] });
                } else if (secondEntry && skipReason) {
                    skipped.push({ actorId: secondEntry.actorId, moveId: secondEntry.moveId,
                        order: secondEntry.order, orderIndex: 1, reason: skipReason });
                } else if (secondEntry) {
                    if (options.fault === 'second-action-fail')
                        throw Error('第二动作 apply 异常（故障注入）');
                    second = execute(secondEntry, 1);
                }
                const battleAfter = this.battle;
                const consumedDraws = rng.snapshot ? rng.snapshot() : 0;
                const exchangeResult: BattleExchangeResult = {
                    playerMoveId, playerOrder, aiMoveId: selection.moveId, aiOrder,
                    firstActorId: first.actorId,
                    secondActorId: second ? second.actorId : secondEntry?.actorId ?? ai.id,
                    leader: { player: player.leader, ai: ai.leader, verified: true },
                    aiSelection: selection, actions: [...actions],
                    ...(skipped.length ? { skipped } : {}),
                    ...(orderTie ? { orderTie } : {}),
                    removalQueue: {
                        battleClosed: battleAfter === null,
                        combatantsAfter: battleAfter ? battleAfter.combatants.map((a) => a.id) : [],
                        exitTriggered: playerMoveId === '90.104' || playerMoveId === '90.7' ||
                            actions.some((a) => (a.movement?.exitBattle?.actorIds.length ?? 0) > 0),
                    },
                    rolls: rng.values(0, consumedDraws), draws: consumedDraws,
                    time: {
                        dateBefore: JSON.parse(dateBefore) as DateParts, dateAfter: { ...this.host.date },
                        turnsBefore, turnsAfter: this.turns, movesLeftBefore, movesLeftAfter: this.movesLeft,
                        roundsBefore, roundsAfter: this.battle?.roundsResolved ?? null,
                    },
                    unsupported: [...new Set(actions.flatMap((action) =>
                        action.movement?.unsupported ?? action.exit?.unsupported ??
                        action.aiAttack?.unsupported ?? action.exchange?.unsupported ?? []))],
                };
                value.result = exchangeResult;
                resultForDetail = exchangeResult;
                actionsForDetail = [...actions];
                this.battleLastExchangeOrder = exchangeResult;
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                const exchangeResult = value.result;
                if (!exchangeResult) return '行动交换未生成结果';
                if (JSON.stringify(this.battleLastExchangeOrder) !== JSON.stringify(exchangeResult))
                    return 'battleLastExchangeOrder 未写入';
                if (exchangeResult.actions.length < 1 || exchangeResult.actions.length > 2)
                    return '行动交换必须执行一次或两次行动';
                if (exchangeResult.actions.length === 2) {
                    const actorIds = exchangeResult.actions.map((a) => a.actorId);
                    if (new Set(actorIds).size !== 2 || !actorIds.includes('player') ||
                        !actorIds.some((id) => id.startsWith('ai:'))) return '行动交换角色重复或缺失';
                    if (exchangeResult.actions[0].order > exchangeResult.actions[1].order)
                        return '行动顺序未按 fOrder 升序执行';
                    if (exchangeResult.firstActorId !== exchangeResult.actions[0].actorId ||
                        exchangeResult.secondActorId !== exchangeResult.actions[1].actorId)
                        return '先手/后手记录与行动列表不一致';
                } else {
                    const skipped = exchangeResult.skipped ?? [];
                    if (skipped.length !== 1) return '跳过第二动作时必须记录一条 skipped';
                    const firstActor = exchangeResult.actions[0].actorId;
                    const secondActor = skipped[0].actorId;
                    if (firstActor === secondActor || new Set([firstActor, secondActor]).size !== 2 ||
                        !firstActor.startsWith('ai:') && firstActor !== 'player' ||
                        !secondActor.startsWith('ai:') && secondActor !== 'player')
                        return '跳过动作的双方角色记录非法';
                    if (exchangeResult.firstActorId !== firstActor ||
                        exchangeResult.secondActorId !== secondActor)
                        return '先手/后手记录与跳过动作不一致';
                    if (skipped[0].noAction) {
                        if (firstActor !== 'player' || secondActor !== exchangeResult.aiSelection.actorId)
                            return 'AI 空行动时只能执行玩家动作并跳过 AI';
                        if (exchangeResult.aiMoveId !== null || exchangeResult.aiSelection.moveId !== null ||
                            skipped[0].moveId !== null) return 'AI 空行动仍记录了动作 ID';
                        if (!exchangeResult.aiSelection.noAction)
                            return 'AI 空行动缺少原因与条件记录';
                    } else if (skipped[0].order < exchangeResult.actions[0].order) {
                        return '行动顺序未按 fOrder 升序执行';
                    }
                }
                if (exchangeResult.actions.some((a) => a.status !== 'committed'))
                    return '行动列表包含未提交行动';
                const totalDraws = exchangeResult.aiSelection.draws.length +
                    exchangeResult.actions.reduce((sum, a) => sum + a.rngDraws, 0);
                if (exchangeResult.draws !== totalDraws)
                    return `交换抽签总数不一致: ${exchangeResult.draws} != ${totalDraws}`;
                if (exchangeResult.rolls.length !== exchangeResult.draws)
                    return '交换随机序列长度与抽签数不一致';
                if ((rng.snapshot ? rng.snapshot() : 0) !== totalDraws)
                    return '交换 RNG 游标与抽签记录不一致';
                if (this.combatTransactions.length !== txLogBefore)
                    return '内层行动事务被重复记录';
                if (JSON.stringify(this.host.date) !== dateBefore)
                    return '行动交换修改了日期';
                const exitTeleported = exchangeResult.actions.some((a) =>
                    (a.movement?.exitBattle?.actions ?? []).some((x) => x.teleportedTo != null));
                if (this.turns !== turnsBefore || (!exitTeleported && this.movesLeft !== movesLeftBefore))
                    return '行动交换推进了时间或 AP';
                const exitLandingCreated = exchangeResult.actions.some((a) =>
                    a.movement?.exitBattle?.landingEncounter?.battleCreated === true);
                if (this.battle && !exitLandingCreated && this.battle.roundsResolved !== roundsBefore)
                    return '行动交换推进了战斗回合';
                let expectedPlayerSleep = playerSleepBefore;
                const aiCreature = this.ai.creatures.find((v) => `ai:${v.id}` === exchangeResult.aiSelection.actorId);
                const aiDeath = exchangeResult.actions.find((a) => a.aiDeath)?.aiDeath ?? null;
                const playerDeath = exchangeResult.actions.find((a) => a.playerDeath)?.playerDeath ?? null;
                if (!aiCreature && !aiDeath) return '行动交换 AI 生物丢失';
                if (aiCreature && aiDeath) return 'AI 死亡后仍在地图 CreatureWorld';
                let expectedAiSleep = aiCreature
                    ? aiSleepBefore.find((e) => e.id === aiCreature.id)?.sleepDebt ?? 0 : 0;
                for (const action of exchangeResult.actions) {
                    if (action.actorId === 'player') {
                        if (action.movement) expectedPlayerSleep += action.movement.fatigue.applied;
                        if (action.exchange) expectedPlayerSleep += action.exchange.fatigue.applied;
                    } else if (action.aiAttack) {
                        expectedAiSleep += action.aiAttack.fatigue.applied;
                    } else if (action.movement) {
                        expectedAiSleep += action.movement.fatigue.applied;
                    }
                }
                if (this.sleepDebt !== expectedPlayerSleep) return '玩家疲劳睡眠债未按一次行动提交';
                if (aiCreature && aiCreature.sleepDebt !== expectedAiSleep)
                    return 'AI 疲劳睡眠债未按一次行动提交';
                if (aiDeath) {
                    if (JSON.stringify(this.battleLastAIDeath) !== JSON.stringify(aiDeath))
                        return '行动交换 AI 死亡结算未写入';
                    if (aiDeath.battleAfter.closed) {
                        if (this.battle !== null) return 'AI 死亡后战场未关闭';
                        if (this.battleEntry !== null) return 'AI 死亡后 battleEntry 未清除';
                    }
                }
                if (playerDeath) {
                    if (this.host.alive !== false) return '玩家死亡后 alive 仍为 true';
                    if (!this.host.gameOver || !this.host.gameOver.active) return '玩家死亡后 GameOver 未激活';
                    if (JSON.stringify(this.battleLastPlayerDeath) !== JSON.stringify(playerDeath))
                        return '行动交换玩家死亡结算未写入';
                    if (this.battle !== null) return '玩家死亡后战场未关闭';
                    if (this.battleEntry !== null) return '玩家死亡后 battleEntry 未清除';
                    if (this.blocked && this.blocked.kind === 'combat') return '玩家死亡后战斗阻断未清除';
                }
                if (exchangeResult.removalQueue.exitTriggered) {
                    const exitMovement = exchangeResult.actions.find((a) => a.movement?.exitBattle)?.movement;
                    const landingCreated = exitMovement?.exitBattle?.landingEncounter?.battleCreated === true;
                    if (landingCreated) {
                        if (this.battle === null) return '撤退落点新战斗丢失';
                        if (this.battleEntry === null) return '撤退落点新战斗入口未记录';
                    } else {
                        if (this.battle !== null) return '退出行动后战场未关闭';
                        if (this.battleEntry !== null) return '退出行动后 battleEntry 未清除';
                    }
                } else if (!this.battle && !aiDeath && !playerDeath) {
                    return '非退出行动交换后战场丢失';
                }
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.restoreSaveRawForRollback(saveRawBefore);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: () => ({
                result: resultForDetail,
                aiSelection: selectionForDetail,
                actions: actionsForDetail,
                coreUnchanged: false,
            }),
            commitReason: '提交 Battle.HandleCombatResponse 单玩家单 AI 交换：确认 leader、按 m_fOrder 排序、同事务 AI GetBattleMove2 选招与双方各一次行动、统一 RNG 流与移除队列；死亡/多 AI/未知 ExitBattle 延后',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        if (result.record.status === 'committed' && result.value?.result) {
            for (const action of result.value.result.actions) {
                if (action.kind !== 'battle-attack') continue;
                for (const msg of action.messages) this.emit(msg.text, msg.color ?? COLORS.default);
            }
        }
        return {
            record: result.record,
            result: result.record.status === 'committed' ? result.value?.result ?? null : null,
            rngCursor: result.rngCursor,
        };
    }

    runCombatTransactionCombatResponse(playerMoveId: string, rolls: RollInput = [],
        options: { fault?: string; overrides?: AISelectionOverrides;
            items?: unknown[] } = {}): {
            record: CombatTransactionRecord; response: BattleLastResponse | null; rngCursor: number;
        } {
        type ResponseValue = { response: BattleLastResponse | null; round: BattleRoundLogEntry | null };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        const txLogBefore = this.combatTransactions.length;
        const dateBefore = JSON.stringify(this.host.date);
        const turnsBefore = this.turns;
        let responseForDetail: BattleLastResponse | null = null;
        let roundForDetail: BattleRoundLogEntry | null = null;
        const result = runCombatTransaction<ResponseValue>({
            kind: 'battle-response', action: `confirm-response:${playerMoveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                if (options.items && options.items.length > 0)
                    return { ok: false, reason: '复杂战斗响应物品尚未支持' };
                if (this.pendingEncounters.some((id) => id !== 236))
                    return { ok: false, reason: '非战斗 Encounter 混入战斗面板，尚未结算' };
                if (this.combatEncounterQueue.some((id) => id !== 236))
                    return { ok: false, reason: '战斗遭遇队列包含非战斗 Encounter，尚未结算' };
                const pre = this.combatExchangePreflight(playerMoveId, options.overrides, () => 0.5);
                if (!pre.ok) return pre;
                if (!this.battle) return { ok: false, reason: '战斗响应缺少 Battle 模型' };
                return { ok: true, value: { response: null, round: null } };
            },
            apply: (value, txRng) => {
                const exchangeFault = options.fault === 'second-action-fail' ? 'second-action-fail' :
                    options.fault === 'drop-fail' ? 'drop-fail' :
                    options.fault === 'save-delete-fail' ? 'save-delete-fail' : undefined;
                const exchange = this.runCombatTransactionExchange(playerMoveId, rng,
                    { suppressRecord: true, overrides: options.overrides, fault: exchangeFault });
                if (exchange.record.status !== 'committed' || !exchange.result)
                    throw Error(exchange.record.reason);
                const exchangeDraws = exchange.record.rngDraws;
                const actionPlayerDied = this.host.alive === false || this.host.gameOver != null ||
                    exchange.result.actions.some((a) => a.playerDeath);
                const encounter: BattleEncounterRef = !actionPlayerDied && this.battle
                    ? { id: 236, type: 2, name: '战斗' }
                    : { id: 0, type: 0, name: '' };
                let appendedEncounterId = 0;
                if (encounter.id !== 0) {
                    this.combatEncounterQueue.push(encounter.id);
                    appendedEncounterId = encounter.id;
                }
                let endSummary: BattleEndDmTurnSummary;
                let endTurnDraws = 0;
                let endPlayerDeath: BattlePlayerDeathSettlement | null = null;
                let endAiDeath: BattleAIDeathSettlement | null = null;
                let endRan = false;
                if (actionPlayerDied) {
                    const date = { ...this.host.date };
                    endSummary = {
                        hours: 0, dateBefore: date, dateAfter: { ...date },
                        turnsBefore: this.turns, turnsAfter: this.turns,
                        playerSleepDebtBefore: this.sleepDebt, playerSleepDebtAfter: this.sleepDebt,
                        aiConditionUpdate: null, aiWounds: null,
                        roundsBefore: null, roundsAfter: null, rolls: [],
                    };
                } else {
                    if (options.fault === 'end-turn-fail' || options.fault === 'end-dm-turn-fail')
                        throw Error('EndDMTurn apply 异常（故障注入）');
                    const landingChecked = exchange.result.actions.some((a) =>
                        a.movement?.exitBattle?.landingEncounter != null);
                    const end = this.runCombatTransactionEndDMTurn(rng,
                        { suppressRecord: true, allowWithoutBattle: true,
                            managedCombatQueue: true, skipEncounterCheck: landingChecked,
                            fault: options.fault === 'drop-fail' ? 'drop-fail' :
                                options.fault === 'save-delete-fail' ? 'save-delete-fail' : undefined });
                    if (end.record.status !== 'committed' || !end.summary)
                        throw Error(end.record.reason);
                    endSummary = end.summary;
                    endTurnDraws = end.record.rngDraws;
                    endPlayerDeath = end.playerDeath;
                    endAiDeath = end.aiDeath;
                    endRan = true;
                }
                const playerDied = actionPlayerDied || endPlayerDeath != null ||
                    this.host.alive === false || this.host.gameOver != null;
                let encounterApplied: BattleEncounterRef | null = null;
                if (this.combatEncounterQueue.length > 0) {
                    const id = this.combatEncounterQueue.pop()!;
                    if (id !== 236) throw Error(`非战斗遭遇 ${id} 尚未结算`);
                    if (this.battle !== null && !playerDied) {
                        encounterApplied = { id: 236, type: 2, name: '战斗' };
                    } else {
                        encounterApplied = null;
                    }
                }
                const exchangeResult = exchange.result;
                const consumed = rng.snapshot ? rng.snapshot() : 0;
                const draws = exchangeDraws + endTurnDraws;
                if (consumed !== draws)
                    throw Error(`战斗响应抽签游标不一致: ${consumed} != ${draws}`);
                const playerWoundCount = this.host.wounds.snapshot()
                    .filter((w) => w.cut > 0 || w.blunt > 0 || w.bleed > 0 || w.infection > 0).length;
                const aiCreature = this.ai.creatures.find((c) =>
                    `ai:${c.id}` === exchangeResult.aiSelection.actorId);
                const aiWoundCount = aiCreature && isAIWoundState(aiCreature.wounds)
                    ? aiCreature.wounds.slots.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0 || s.infection > 0).length
                    : 0;
                const response: BattleLastResponse = {
                    moveId: playerMoveId, encounter, appendedEncounterId, encounterApplied,
                    combatEncounterQueueAfter: [...this.combatEncounterQueue],
                    exchange: exchangeResult, endDmTurn: endSummary,
                    rolls: rng.values(0, consumed), draws, exchangeDraws, endTurnDraws,
                    battleClosed: this.battle === null,
                    ...(playerDied ? { playerDied: true } : {}),
                    messages: exchangeResult.actions.flatMap((a) => a.messages).map((m) => ({ ...m })),
                    unsupported: [...new Set([...exchangeResult.unsupported,
                        ...this.unsupported.slice(unsupportedBefore)])],
                };
                this.battleLastResponse = response;
                const roundEntry: BattleRoundLogEntry = {
                    round: this.battleRoundLog.length + 1, moveId: playerMoveId, at: { ...this.host.date },
                    firstActorId: exchangeResult.firstActorId, secondActorId: exchangeResult.secondActorId,
                    aiMoveId: exchangeResult.aiMoveId, exchangeDraws, endTurnDraws, draws,
                    dateBefore: { ...exchangeResult.time.dateBefore }, dateAfter: { ...this.host.date },
                    turnsBefore: exchangeResult.time.turnsBefore, turnsAfter: this.turns,
                    roundsBefore: exchangeResult.time.roundsBefore,
                    roundsAfter: this.battle ? this.battle.roundsResolved : null,
                    playerWounds: playerWoundCount, aiWounds: aiWoundCount,
                    encounterId: encounter.id, battleClosed: this.battle === null,
                    messages: response.messages.map((m) => ({ ...m })), unsupported: [...response.unsupported],
                };
                this.battleRoundLog.push(roundEntry);
                value.response = response;
                value.round = roundEntry;
                responseForDetail = response;
                roundForDetail = roundEntry;
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                const response = value.response;
                const roundEntry = value.round;
                if (!response || !roundEntry) return '战斗响应未生成结果';
                if (JSON.stringify(this.battleLastResponse) !== JSON.stringify(response))
                    return 'battleLastResponse 未写入';
                if (JSON.stringify(this.battleRoundLog[this.battleRoundLog.length - 1]) !== JSON.stringify(roundEntry))
                    return 'battleRoundLog 未记录当前回合';
                if (response.draws !== response.exchangeDraws + response.endTurnDraws)
                    return '战斗响应抽签总数不一致';
                if (response.rolls.length !== response.draws)
                    return '战斗响应随机序列长度与抽签数不一致';
                if ((rng.snapshot ? rng.snapshot() : 0) !== response.draws)
                    return '战斗响应 RNG 游标与抽签记录不一致';
                if (this.combatTransactions.length !== txLogBefore)
                    return '战斗响应内层事务被重复记录';
                const actionPlayerDied = response.exchange.actions.some((a) => a.playerDeath);
                const endPlayerDied = response.endDmTurn.playerDeath != null;
                const endAiDied = response.endDmTurn.aiDeath != null;
                const endRan = response.endDmTurn.hours > 0 || endPlayerDied || endAiDied;
                const playerDied = response.playerDied === true || this.host.alive === false ||
                    this.host.gameOver != null;
                if (actionPlayerDied) {
                    if (endPlayerDied || endAiDied || response.endDmTurn.hours !== 0)
                        return '行动中玩家死亡不应执行 EndDMTurn 或回合末死亡结算';
                }
                if (playerDied) {
                    if (this.host.alive !== false) return '战斗响应玩家死亡后 alive 仍为 true';
                    if (!this.host.gameOver || !this.host.gameOver.active)
                        return '战斗响应玩家死亡后 GameOver 未激活';
                    if (!response.playerDied) return '玩家死亡响应缺少 playerDied 标记';
                    if (JSON.stringify(this.host.date) !== JSON.stringify(response.endDmTurn.dateAfter))
                        return '玩家死亡响应日期与记录不一致';
                    if (actionPlayerDied) {
                        if (this.turns !== turnsBefore || this.turns !== response.endDmTurn.turnsAfter)
                            return '玩家行动中死亡响应不应推进世界回合';
                        if (response.endDmTurn.hours !== 0) return '玩家死亡响应不应执行正常 EndDMTurn';
                        if (response.endDmTurn.roundsBefore !== null || response.endDmTurn.roundsAfter !== null)
                            return '玩家行动中死亡响应不应记录战斗回合推进';
                        if (response.encounter.id !== 0 || response.appendedEncounterId !== 0)
                            return '玩家行动中死亡后不应追加战斗遭遇 236';
                        if (response.endDmTurn.playerDeath || response.endDmTurn.aiDeath)
                            return '玩家行动中死亡不应记录回合末死亡结算';
                    } else {
                        if (!endPlayerDied || !response.endDmTurn.playerDeath)
                            return '回合末玩家死亡响应缺少 EndDMTurn 死亡结算';
                        if (this.turns !== turnsBefore + 1 || this.turns !== response.endDmTurn.turnsAfter)
                            return '回合末玩家死亡响应未推进一次回合';
                        if (response.endDmTurn.turnsBefore !== response.exchange.time.turnsBefore)
                            return '回合末玩家死亡 EndDMTurn 回合前记录不一致';
                        if (response.endDmTurn.hours !== 0.01)
                            return '回合末玩家死亡响应未记录本次 EndDMTurn 时间推进';
                        if (response.endDmTurn.roundsAfter !== null)
                            return '回合末玩家死亡后不得记录战斗回合推进';
                        if (response.endDmTurn.roundsBefore !== response.exchange.time.roundsAfter)
                            return '回合末玩家死亡 EndDMTurn 回合起点与行动交换不一致';
                        if (JSON.stringify(this.battleLastPlayerDeath) !== JSON.stringify(response.endDmTurn.playerDeath))
                            return '回合末玩家死亡结算未写入 battleLastPlayerDeath';
                        if (response.endDmTurn.aiDeath)
                            return '玩家回合末死亡时不应同时结算 AI 死亡';
                    }
                } else {
                    if (this.turns !== response.exchange.time.turnsBefore + 1 ||
                        this.turns !== response.endDmTurn.turnsAfter)
                        return '战斗响应 EndDMTurn 未推进一次回合';
                    if (response.endDmTurn.turnsBefore !== response.exchange.time.turnsBefore)
                        return 'EndDMTurn 回合前记录与行动交换不一致';
                    if (JSON.stringify(this.host.date) !== JSON.stringify(response.endDmTurn.dateAfter))
                        return '战斗响应日期与 EndDMTurn 记录不一致';
                    if (response.endDmTurn.dateBefore.day !== response.exchange.time.dateBefore.day ||
                        response.endDmTurn.dateBefore.hour !== response.exchange.time.dateBefore.hour)
                        return '行动交换与 EndDMTurn 日期起点不一致';
                    if (JSON.stringify(this.host.date) === dateBefore && response.endDmTurn.hours > 0)
                        return '战斗响应未推进 0.01h 日期';
                    if (this.turns !== turnsBefore + 1) return '战斗响应未推进世界回合';
                    if (response.endDmTurn.hours !== 0.01)
                        return '存活或 AI 死亡响应应记录 EndDMTurn 0.01h 时间推进';
                    if (endPlayerDied) return '玩家未死亡却记录回合末玩家死亡';
                    if (endAiDied) {
                        if (!response.endDmTurn.aiDeath)
                            return '回合末 AI 死亡响应缺少 EndDMTurn 死亡结算';
                        if (JSON.stringify(this.battleLastAIDeath) !== JSON.stringify(response.endDmTurn.aiDeath))
                            return '回合末 AI 死亡结算未写入 battleLastAIDeath';
                        if (this.ai.creatures.some((v) => v.id === response.endDmTurn.aiDeath!.creatureId))
                            return '回合末 AI 死亡后仍在地图 CreatureWorld';
                        if (response.endDmTurn.roundsAfter !== null)
                            return '回合末 AI 死亡后不得记录战斗回合推进';
                    }
                }
                if (response.battleClosed) {
                    if (this.battle !== null) return '退出战斗响应后战场未关闭';
                    if (endPlayerDied || endAiDied) {
                        if (response.endDmTurn.roundsAfter !== null)
                            return '回合末死亡关闭战场后不应记录战斗回合推进';
                        if (response.endDmTurn.roundsBefore !== response.exchange.time.roundsAfter)
                            return '回合末死亡关闭战场的回合起点不一致';
                    } else if (response.endDmTurn.roundsBefore !== null || response.endDmTurn.roundsAfter !== null) {
                        return '关闭战场后的 EndDMTurn 不应记录战斗回合推进';
                    }
                } else {
                    if (!this.battle) return '非退出战斗响应后战场丢失';
                    if (endPlayerDied || endAiDied) return '回合末死亡后战场未关闭';
                    const landingNewBattle = response.exchange.actions.some((a) =>
                        a.movement?.exitBattle?.landingEncounter?.battleCreated === true);
                    const expectedRoundsBefore = landingNewBattle
                        ? response.exchange.time.roundsAfter : response.exchange.time.roundsBefore;
                    if (this.battle.roundsResolved !== (expectedRoundsBefore ?? -1) + 1)
                        return '战斗响应 battle.roundsResolved 未推进';
                    if (response.endDmTurn.roundsAfter !== this.battle.roundsResolved)
                        return 'EndDMTurn 战斗回合记录不一致';
                }
                if (JSON.stringify(this.combatEncounterQueue) !== JSON.stringify(response.combatEncounterQueueAfter))
                    return '战斗遭遇队列与响应记录不一致';
                if (response.encounter.id === 236 && response.appendedEncounterId !== 236)
                    return '战斗遭遇 236 未追加';
                if (response.encounter.id === 0 && response.appendedEncounterId !== 0)
                    return '空遭遇不应追加';
                if (response.encounter.id === 236 && response.encounterApplied == null) {
                    if (response.encounterApplied !== null) return '战斗遭遇 236 应用记录非法';
                    if (!playerDied && !response.battleClosed && this.battle !== null)
                        return '战斗遭遇 236 未在 NextEncounter 中应用';
                }
                if (response.encounter.id === 236 && response.encounterApplied != null &&
                    response.encounterApplied.id !== 236)
                    return '战斗遭遇 236 应用记录不匹配';
                if (!endRan && (response.endDmTurn.playerDeath || response.endDmTurn.aiDeath))
                    return '未执行 EndDMTurn 却记录回合末死亡结算';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.restoreSaveRawForRollback(saveRawBefore);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: () => ({
                response: responseForDetail, round: roundForDetail,
                coreUnchanged: false,
            }),
            commitReason: '提交 GUIInventory.ConfirmResponse 战斗响应：Battle.HandleCombatResponse 交换事务 + Encounter 236 追加/应用 + EndDMTurn(0.01,true,true) 原子提交；非战斗遭遇链/响应物品继续阻断',
        });
        if (!result.record.applied) {
            this.recordCombatTransaction(result.record);
            return { record: result.record, response: null, rngCursor: result.rngCursor };
        }
        this.recordCombatTransaction(result.record);
        if (result.record.status === 'committed' && result.value?.response) {
            const resp = result.value.response;
            for (const msg of [...(resp.endDmTurn.aiDeath?.messages ?? []),
                ...(resp.endDmTurn.playerDeath?.messages ?? [])]) {
                this.emit(msg.text, msg.color ?? COLORS.default);
            }
        }
        return {
            record: result.record,
            response: result.record.status === 'committed' ? result.value?.response ?? null : null,
            rngCursor: result.rngCursor,
        };
    }

    confirmBattleResponse(playerMoveId: string, rolls?: number[],
        options: { fault?: string; overrides?: AISelectionOverrides;
            items?: unknown[] } = {}): {
            record: CombatTransactionRecord; response: BattleLastResponse | null; rngCursor: number;
        } {
        const production = rolls === undefined;
        const result = this.runCombatTransactionCombatResponse(
            playerMoveId, production ? this.productionView() : rolls, options);
        if (production && result.record.status === 'committed') this.commitProductionRng();
        return result;
    }

    confirmBattleExchange(playerMoveId: string, rolls?: number[],
        options: { fault?: string; overrides?: AISelectionOverrides;
            suppressRecord?: boolean } = {}): {
            record: CombatTransactionRecord; result: BattleExchangeResult | null; rngCursor: number;
        } {
        const production = rolls === undefined;
        const result = this.runCombatTransactionExchange(
            playerMoveId, production ? this.productionView() : rolls, options);
        if (production && result.record.status === 'committed') this.commitProductionRng();
        return result;
    }

        runCombatTransactionMove(creatureId: number, moveId: string): {
        record: CombatTransactionRecord; response: { ok: false; reason: string }; battleUnchanged: boolean;
    } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const battleBefore = JSON.stringify(this.battle);
        let response: { ok: false; reason: string } = { ok: false, reason: '生物已不存在' };
        const result = runCombatTransaction<{ creatureId: number; templateId: number; moveId: string }>({
            kind: 'battle-move', action: `${creatureId}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: '生物已不存在', detail: { creatureId, moveId } };
                response = this.tryBattleMove(creatureId, moveId);
                return { ok: false, reason: response.reason, detail: {
                    creatureId, templateId: c.templateId, moveId, at: { x: c.col, y: c.row },
                    response, battleUnchanged: JSON.stringify(this.battle) === battleBefore,
                } };
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: () => ({ creatureId, moveId, response, battleUnchanged: JSON.stringify(this.battle) === battleBefore }),
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, response, battleUnchanged: JSON.stringify(this.battle) === battleBefore };
    }

    runCombatTransactionFormula(input: {
        attack?: Parameters<typeof previewAttackCheck>[0];
        trip?: Parameters<typeof previewTripCheck>[0];
    }): { record: CombatTransactionRecord; result: { attack: AttackCheckPreview | null; trip: TripCheckPreview | null } } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const result = runCombatTransaction<{ attack: AttackCheckPreview | null; trip: TripCheckPreview | null }>({
            kind: 'battle-formula', action: input.attack ? 'check-attack' : input.trip ? 'check-trip' : 'empty',
            rng, capture: () => this.combatCoreFingerprint(),
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            preflight: () => ({ ok: true, value: {
                attack: input.attack ? previewAttackCheck(input.attack) : null,
                trip: input.trip ? previewTripCheck(input.trip) : null,
            } }),
            validate: (value) => value.attack || value.trip ? null : '缺少 CheckAttack/CheckTrip 公式输入',
            detail: (value) => value ? { attack: value.attack, trip: value.trip } : {},
            readOnlyReason: '只读 CheckAttack/CheckTrip 公式事务：不提交世界状态或随机数',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, result: result.value ?? { attack: null, trip: null } };
    }

    // Stage-1 audit hook: mutate every snapshot category inside a transaction
    // boundary to prove commit/refusal/exception/validation rollback fidelity.
    runCombatTransactionSnapshotAudit(mode: 'commit' | 'preflight-fail' | 'apply-throw' | 'validate-fail',
        rolls: number[] = [0.11, 0.22, 0.33, 0.44]): {
        record: CombatTransactionRecord; rngCursor: number; mutated: boolean;
    } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const mutate = (txRng: () => number): void => {
            this.host.date.hour = (this.host.date.hour + 1) % 24;
            this.turns += 1;
            this.movesLeft = Math.max(0, this.movesLeft - 1);
            this.reserveRemaining += 1;
            this.asleep = !this.asleep;
            this.hoursSlept += 1;
            this.m_bResting = !this.m_bResting;
            this.sleepDebt += 1;
            this.foodDebt += 1;
            this.waterDebt += 1;
            this.coreTemp += 1;
            this.blood = Math.max(0.05, this.blood - 0.05);
            this.immune = Math.max(0.05, this.immune - 0.05);
            this.pain += 0.05;
            this.host.conditions.set(999, (this.host.conditions.get(999) ?? 0) + 1);
            for (const item of this.host.inv.items.values()) {
                item.durability = Math.max(0, item.durability - 0.1);
                item.desc += ' [audit]';
            }
            for (const wound of this.host.wounds.slots) {
                wound.cut = Math.min(1, wound.cut + 0.01);
                wound.blunt = Math.min(1, wound.blunt + 0.01);
                wound.bleed = Math.min(1, wound.bleed + 0.01);
                wound.conditions.set(999, 1);
            }
            for (const c of this.ai.creatures) {
                c.movesLeft += 1;
                c.sleepDebt += 1; c.foodDebt += 1; c.waterDebt += 1;
                c.detectionLevel += 0.01;
                c.vitals.blood = Math.max(0, c.vitals.blood - 0.01);
                c.vitals.coreTemp += 1;
                c.conditions.push(999);
                c.wounds = c.wounds ? { ...c.wounds, audit: Number(c.wounds.audit ?? 0) + 1 } : { audit: 1 };
                c.home.x += 1;
                c.waypoints.push({ x: 0, y: 0, encounterId: 0 });
                c.lastFail = { x: 1, y: 2 };
                c.lastFailTimer += 1;
            }
            if (this.battle) {
                this.battle.cover = (this.battle.cover + 0.1) % 1;
                this.battle.roundsResolved += 1;
                if (this.battle.pairs[0]) this.battle.pairs[0].range += 1;
                if (this.battle.combatants[0]) this.battle.combatants[0].chargesLeft =
                    (this.battle.combatants[0].chargesLeft ?? 0) + 1;
            }
            this.battleEntry = this.battleEntry
                ? { ...this.battleEntry, reason: this.battleEntry.reason + ' [audit]' }
                : { creatureId: -1, templateId: -1, at: { x: 0, y: 0 }, reason: 'audit' };
            this.battleLastAttempt = this.battleLastAttempt
                ? { ...this.battleLastAttempt, reason: this.battleLastAttempt.reason + ' [audit]' }
                : { creatureId: -1, templateId: -1, action: 'audit', at: { x: 0, y: 0 }, reason: 'audit' };
            this.blocked = this.blocked
                ? { ...this.blocked, reason: (this.blocked.reason ?? '') + ' [audit]' }
                : { triggerIds: [], encounterIds: [999], encounterId: 999, name: 'audit', triggerNames: [] };
            this.pendingEncounters.push(999);
            txRng();
            txRng();
        };
        const result = runCombatTransaction<{ mode: string }>({
            kind: 'snapshot-audit', action: `snapshot-audit:${mode}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: mode === 'commit',
            preflight: (txRng) => {
                if (mode === 'preflight-fail') {
                    mutate(txRng);
                    return { ok: false, reason: '审计预检失败：必须恢复完整快照与随机游标' };
                }
                return { ok: true, value: { mode } };
            },
            apply: (_value, txRng) => {
                mutate(txRng);
                if (mode === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: () => {
                if (mode === 'validate-fail') return '审计校验失败：必须恢复完整快照与随机游标';
                if (mode === 'commit') {
                    if (!this.host.conditions.has(999)) return '审计提交未改变条件';
                    if (!this.battleLastAttempt) return '审计提交未记录战斗尝试';
                    if (!this.pendingEncounters.includes(999)) return '审计提交未记录待处理遭遇';
                }
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: () => ({
                mode, rngCursor: rng.snapshot?.() ?? null,
                date: { ...this.host.date }, turns: this.turns, movesLeft: this.movesLeft,
                reserveRemaining: this.reserveRemaining, asleep: this.asleep, resting: this.m_bResting,
                sleepDebt: this.sleepDebt, foodDebt: this.foodDebt, waterDebt: this.waterDebt,
                vitals: { ...this.host.vitals }, conditions: [...this.host.conditions.entries()],
                items: this.host.inv.items.size, wounds: this.host.wounds.snapshot().length,
                creatures: this.ai.creatures.length, battle: this.battle != null,
                battleEntry: this.battleEntry != null, battleLastAttempt: this.battleLastAttempt != null,
                blocked: this.blocked != null, pendingEncounters: [...this.pendingEncounters],
            }),
            commitReason: '审计事务提交：完整快照世界变更与随机游标已保留',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, rngCursor: result.rngCursor, mutated: mode === 'commit' };
    }

    battleOptionRanges(actor: 'player' | number): BattleOptionRanges | null {
        if (!this.battle) return null;
        const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
        try {
            return battleOptionRanges(this.battle, actorId);
        } catch {
            return null;
        }
    }

    battlePlayerStatus(): string {
        return this.playerStatus();
    }

    battleCreatureStatus(c: MapCreature): string {
        return this.creatureStatus(c);
    }

    battlePlayerWeaponName(): string {
        return this.playerWeaponName();
    }

    battleCreatureWeaponName(c: MapCreature): string {
        return this.creatureWeaponName(c);
    }

    battleHitPreview(actor: 'player' | number, targetId?: string): {
        actorId: string; targetId: string; pairRange: number; effectiveRange: number;
        type: 0 | 1; branch: 'normal' | 'unspotted' | 'sleep-awake' | 'unresolved';
        chance: number | null;
        formula: { defense: number; light: number; type: 0 | 1; range: number; modeRange: number;
            precip: boolean; cover: number; modifier: number } | null;
        reason: string; readOnly: true;
    } | null {
        const battle = this.battle;
        if (!battle) return null;
        const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
        const us = battle.combatants.find((a) => a.id === actorId);
        if (!us) return null;
        const pair = battle.pairs.find((p) => p.us === actorId && (!targetId || p.them === targetId));
        if (!pair) return null;
        const sight = this.effectivePairSight(battle, pair);
        const them = battle.combatants.find((a) => a.id === pair.them);
        if (!them) return null;
        const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
        const type: 0 | 1 = us.modeType === 1 ? 1 : 0;
        const range = effectiveRange(pair, us);
        let branch: 'normal' | 'unspotted' | 'sleep-awake' | 'unresolved' = 'normal';
        let chance: number | null = null;
        let formula: { defense: number; light: number; type: 0 | 1; range: number; modeRange: number;
            precip: boolean; cover: number; modifier: number } | null = null;
        let reason = '只读命中率预览：不消费随机数、不改世界状态';
        if (us.modeRange == null) {
            branch = 'unresolved';
            reason = '当前攻击模式射程未解析';
        } else if (pair.usSpotted == null) {
            branch = 'unresolved';
            reason = 'CombatPair 视野未解析';
        } else if (them.asleep) {
            branch = 'sleep-awake';
            reason = `睡眠目标：觉察判定 > ${them.sleepAwareness} 自动命中，否则进入普通命中`;
        } else if (!sight.usSpotted) {
            branch = 'unspotted';
            reason = '目标未发现攻击者：自动命中';
        } else {
            formula = { defense: them.defense, light: tileLight + them.light - us.minLight, type,
                range, modeRange: us.modeRange, precip: this.weather?.bPrecip ?? false,
                cover: them.cover, modifier: 1 };
            chance = attackHitChance(formula);
        }
        return { actorId, targetId: pair.them, pairRange: pair.range, effectiveRange: range, type,
            branch, chance, formula, reason, readOnly: true };
    }

    battleMoveCheck(actor: 'player' | number, moveId: string, roll?: number): {
        pairUs: string; pairThem: string; filter: MoveFilter;
    } | null {
        const battle = this.battle;
        const move = this.host.data.battleMoves.find((m) => m.id === moveId);
        if (!battle || !move) return null;
        const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
        const effective = this.cloneBattleWithEffectiveSight(battle);
        const pair = effective.pairs.find((p) => p.us === actorId);
        if (!pair) return null;
        return { pairUs: pair.us, pairThem: pair.them,
            filter: checkBattleMoveAvailability(effective, pair, move, roll != null ? { roll } : {}) };
    }

    runCombatTransactionMoveAudit(actor: 'player' | number, moveId: string, roll?: number): {
        record: CombatTransactionRecord; filter: MoveFilter | null;
    } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const battleBefore = JSON.stringify(this.battle);
        const coreBefore = this.combatCoreFingerprint();
        const result = runCombatTransaction<{ filter: MoveFilter }>({
            kind: 'battle-move-audit', action: `${actor}:${moveId}`,
            rng, capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                if (roll != null && (!Number.isFinite(roll) || roll < 0 || roll >= 1))
                    return { ok: false, reason: '假设 FLAT 抽签必须在 [0,1) 内' };
                const check = this.battleMoveCheck(actor, moveId, roll);
                if (!check) return { ok: false, reason: '战场、配对或 BattleMove XML 不存在，无法审计可用性' };
                return { ok: true, value: { filter: check.filter } };
            },
            validate: (value) => value.filter.checks.length > 0 ? null : 'BattleMove 可用性缺少检查轨迹',
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                actor, moveId, roll: roll ?? null,
                filter: value?.filter ?? null,
                battleUnchanged: JSON.stringify(this.battle) === battleBefore,
                stateUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            readOnlyReason: '只读 BattleMove 可用性审计：显式假设抽签不消耗真实随机数，不提交战斗动作',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, filter: result.value?.filter ?? null };
    }

    runCombatTransactionOrderAudit(playerMoveId: string, aiMoveId: string): {
        record: CombatTransactionRecord; audit: BattleOrderAudit | null;
    } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const battleBefore = JSON.stringify(this.battle);
        const coreBefore = this.combatCoreFingerprint();
        const result = runCombatTransaction<{ audit: BattleOrderAudit }>({
            kind: 'battle-order', action: `order:${playerMoveId}:${aiMoveId}`,
            rng, capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能审计行动顺序' };
                const data = this.host.data;
                const playerMove = data.battleMoves.find((m) => m.id === playerMoveId);
                if (!playerMove) return { ok: false, reason: `玩家行动 ${playerMoveId} 未在 XML 中定义` };
                const aiMove = data.battleMoves.find((m) => m.id === aiMoveId);
                if (!aiMove) return { ok: false, reason: `AI 行动 ${aiMoveId} 未在 XML 中定义` };
                if (!Number.isFinite(playerMove.order) || !Number.isFinite(aiMove.order))
                    return { ok: false, reason: 'BattleMove fOrder 不是有限数值' };
                if (battle.combatants.length < 2 || battle.combatants.length > 3 ||
                    battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                    return { ok: false, reason: '行动顺序审计仅支持单玩家与一至两个 AI 的完整 CombatPair' };
                const playerPair = battle.pairs.find((p) => p.us === 'player');
                if (!playerPair) return { ok: false, reason: '玩家战场配对不存在' };
                const aiId = playerPair.them;
                const aiPair = battle.pairs.find((p) => p.us === aiId && p.them === 'player');
                const player = battle.combatants.find((a) => a.id === 'player');
                const ai = battle.combatants.find((a) => a.id === aiId);
                if (!aiPair || !player || !ai)
                    return { ok: false, reason: '玩家与 AI 的双向战斗配对不存在' };
                const aiActors = battle.combatants.filter((a) => a.id.startsWith('ai:'));
                if (aiActors.some((a) => !battle.pairs.some((p) => p.us === a.id && p.them === 'player')))
                    return { ok: false, reason: '多 AI 行动顺序缺少与玩家的双向 CombatPair' };
                const playerOrder = playerMove.order;
                const aiOrder = aiMove.order;
                const entries = [
                    { actorId: 'player', moveId: playerMoveId, order: playerOrder },
                    ...aiActors.map((a) => ({ actorId: a.id, moveId: aiMoveId, order: aiOrder })),
                ].sort((a, b) => a.order - b.order);
                const tiedWith = (entry: { order: number }): boolean =>
                    entries.some((other) => other !== entry && Math.abs(other.order - entry.order) <= 1e-9);
                const tie = entries.some((entry) => tiedWith(entry));
                const sorted = entries.map((entry) => ({ ...entry, tie: tiedWith(entry) }));
                const tieActors = tie ? sorted.filter((entry) => entry.tie).map((entry) => entry.actorId) : [];
                const leaderVerified = battle.orderVerified && battle.combatants.every((a) => a.leader != null);
                const blockers: string[] = [];
                if (tie) blockers.push('order-tie-unresolved');
                if (!leaderVerified) blockers.push('leader-unverified');
                blockers.push('ai-move-selection-unresolved');
                const multi = battle.combatants.length > 2;
                const audit: BattleOrderAudit = {
                    playerMoveId, aiMoveId, playerOrder, aiOrder,
                    playerLeader: player.leader, aiLeader: ai.leader,
                    orderVerified: battle.orderVerified, leaderVerified,
                    aiSelectionAssumed: true, sorted, tie, tieActors,
                    nextActor: tie ? null : sorted[0].actorId,
                    exchangeAllowed: blockers.length === 0, blockers,
                    originalCombatantOrder: battle.combatants.map((a) => a.id),
                    ...(multi ? { multi: true,
                        aiOrders: aiActors.map((a) => ({ actorId: a.id, moveId: aiMoveId,
                            order: aiOrder, leader: a.leader })) } : {}),
                    readOnly: true,
                };
                return { ok: true, value: { audit } };
            },
            validate: (value) => {
                if (value.audit.sorted.length !== value.audit.originalCombatantOrder.length)
                    return '行动顺序审计条目与战斗者数量不一致';
                if (value.audit.tie && value.audit.nextActor !== null)
                    return '平手顺序不得推断先手';
                if (!value.audit.tie && value.audit.nextActor !== value.audit.sorted[0].actorId)
                    return '非平手先手与排序不一致';
                if (value.audit.exchangeAllowed && value.audit.blockers.length > 0)
                    return '仍有阻断时不得允许交换';
                if (JSON.stringify(this.battle) !== battleBefore)
                    return '只读行动顺序审计改变了战场';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                audit: value?.audit ?? null,
                battleUnchanged: JSON.stringify(this.battle) === battleBefore,
                stateUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            readOnlyReason: '只读行动顺序审计：按 BattleMove fOrder 升序报告先手；平手、leader 未验证与 AI GetBattleMove2 未解析均阻止真实交换',
        });
        this.recordCombatTransaction(result.record);
        if (result.value?.audit) this.battleLastOrderAudit = result.value.audit;
        return { record: result.record, audit: result.value?.audit ?? null };
    }

    private applyCombatConditionToPlayer(rawId: number, rng: () => number): { effect: string; added: number[]; removed: number[] } {
        const id = Math.abs(rawId);
        if (rawId > 0) {
            if (id === 155) {
                if (this.host.worldAddCondition) this.host.worldAddCondition(98, rng);
                else this.rawAdd(98);
                this.recomputeStats();
                return { effect: 'just-moved', added: [98], removed: [] };
            }
            const def = this.host.data.conditions.get(id);
            const had143 = this.hasCondition(143);
            const had147 = this.hasCondition(147);
            if (this.host.worldAddCondition) this.host.worldAddCondition(id, rng);
            else this.rawAdd(id);
            if (def?.fieldNames.includes('KnockDown')) {
                if (!this.host.worldAddCondition) {
                    this.rawAdd(143);
                    this.rawAdd(147);
                }
                this.recomputeStats();
                const added: number[] = [];
                if (!had143 && this.hasCondition(143)) added.push(143);
                if (!had147 && this.hasCondition(147)) added.push(147);
                return { effect: 'knockdown', added, removed: [] };
            }
            this.recomputeStats();
            if (id === 142) return { effect: 'exit-battle', added: [id], removed: [] };
            return { effect: 'add', added: [id], removed: [] };
        }
        const present = this.hasCondition(id);
        if (present) {
            if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(id, rng);
            else this.rawRemove(id);
            this.recomputeStats();
        }
        return { effect: present ? 'remove' : 'remove-noop', added: [], removed: present ? [id] : [] };
    }

    private applyCombatConditionToAi(c: MapCreature, rawId: number, nowMs: number,
        _rng: () => number = Math.random): { effect: string; added: number[]; removed: number[] } {
        const id = Math.abs(rawId);
        const data = this.host.data;
        const addOne = (cid: number): boolean => {
            const def = data.conditions.get(cid);
            if (def?.stackable) {
                const first = !c.conditions.includes(cid);
                c.conditions.push(cid);
                if (def.duration > 0 && (def.resetTimer || first)) c.conditionStartMs[cid] = nowMs;
                return first;
            }
            if (!c.conditions.includes(cid)) {
                c.conditions.push(cid);
                if (def && def.duration > 0) c.conditionStartMs[cid] = nowMs;
                return true;
            }
            return false;
        };
        if (rawId > 0) {
            if (id === 155) {
                addOne(98);
                return { effect: 'just-moved', added: [98], removed: [] };
            }
            const def = data.conditions.get(id);
            addOne(id);
            if (def?.fieldNames.includes('KnockDown')) {
                const added = [id];
                if (addOne(143)) added.push(143);
                if (addOne(147)) added.push(147);
                return { effect: 'knockdown', added, removed: [] };
            }
            if (id === 142) return { effect: 'exit-battle', added: [id], removed: [] };
            return { effect: 'add', added: [id], removed: [] };
        }
        const removed: number[] = [];
        while (c.conditions.includes(id)) {
            c.conditions.splice(c.conditions.indexOf(id), 1);
            delete c.conditionStartMs[id];
            removed.push(id);
        }
        return { effect: removed.length ? 'remove' : 'remove-noop', added: [], removed };
    }

    private captureConditionWoundState(actorId: string): Map<number, { slotName: string; value: CombatWoundValueSnapshot }> {
        const out = new Map<number, { slotName: string; value: CombatWoundValueSnapshot }>();
        if (actorId === 'player') {
            for (const w of this.host.wounds.snapshot()) {
                out.set(w.id, { slotName: w.name, value: {
                    cut: w.cut, blunt: w.blunt, bleed: w.bleed, infection: w.infection, pain: w.pain,
                    staunched: w.staunched, splinted: w.splinted, healed: w.healed,
                    cutArmor: w.cutArmor, bluntArmor: w.bluntArmor,
                    conditions: w.conditions.map((c) => c.id).sort((a, b) => a - b),
                } });
            }
            return out;
        }
        const c = this.ai.creatures.find((v) => `ai:${v.id}` === actorId);
        if (c && isAIWoundState(c.wounds)) {
            for (const slot of c.wounds.slots) {
                out.set(slot.id, { slotName: String(slot.id), value: {
                    cut: slot.cut, blunt: slot.blunt, bleed: slot.bleed, infection: slot.infection, pain: slot.pain,
                    staunched: slot.staunched, splinted: slot.splinted, healed: slot.healed,
                    cutArmor: slot.cutArmor, bluntArmor: slot.bluntArmor,
                    conditions: slot.conditions.map(([id]) => id).sort((a, b) => a - b),
                } });
            }
        }
        return out;
    }

    private diffConditionWoundState(
        before: Map<number, { slotName: string; value: CombatWoundValueSnapshot }>,
        after: Map<number, { slotName: string; value: CombatWoundValueSnapshot }>,
    ): CombatWoundChange[] {
        const changes: CombatWoundChange[] = [];
        for (const [slotId, a] of after) {
            const b = before.get(slotId);
            if (!b) continue;
            if (JSON.stringify(b.value) === JSON.stringify(a.value)) continue;
            changes.push({ slotId, slotName: a.slotName, before: b.value, after: a.value });
        }
        return changes;
    }

    private changedPlayerWoundSlots(beforeJson: string): number[] {
        const before = JSON.parse(beforeJson) as {
            id: number; cut: number; blunt: number; bleed: number; infection: number; pain: number;
            staunched: boolean; splinted: boolean; healed: boolean; cutArmor: number; bluntArmor: number;
            conditions: { id: number; stack: number }[];
        }[];
        const beforeById = new Map(before.map((w) => [w.id, w]));
        const changed: number[] = [];
        for (const w of this.host.wounds.snapshot()) {
            const b = beforeById.get(w.id);
            if (!b) continue;
            const conditions = w.conditions.map((c) => ({ id: c.id, stack: c.stack }))
                .sort((a, b2) => a.id - b2.id || a.stack - b2.stack);
            const beforeConditions = [...b.conditions].sort((a, b2) => a.id - b2.id || a.stack - b2.stack);
            if (b.cut !== w.cut || b.blunt !== w.blunt || b.bleed !== w.bleed ||
                b.infection !== w.infection || b.pain !== w.pain ||
                b.staunched !== w.staunched || b.splinted !== w.splinted || b.healed !== w.healed ||
                b.cutArmor !== w.cutArmor || b.bluntArmor !== w.bluntArmor ||
                JSON.stringify(beforeConditions) !== JSON.stringify(conditions)) changed.push(w.id);
        }
        return changed;
    }

    private applyCombatConditionRaw(actorId: string, rawId: number, nowMs: number, rng: () => number): {
        effect: string; added: number[]; removed: number[]; targetId: string; woundEffects: CombatWoundChange[];
    } {
        const before = this.captureConditionWoundState(actorId);
        let res: { effect: string; added: number[]; removed: number[] };
        if (actorId === 'player') res = this.applyCombatConditionToPlayer(rawId, rng);
        else {
            const c = this.ai.creatures.find((v) => `ai:${v.id}` === actorId);
            if (!c) throw Error(`条件效果目标 AI ${actorId} 不存在`);
            res = this.applyCombatConditionToAi(c, rawId, nowMs, rng);
        }
        const after = this.captureConditionWoundState(actorId);
        return { ...res, targetId: actorId, woundEffects: this.diffConditionWoundState(before, after) };
    }

    private combatConditionApplicationIssue(rawId: number, target: 'actor' | 'pair'): string | null {
        const id = Math.abs(rawId);
        const def = this.host.data.conditions.get(id);
        if (!def) return `条件 ${id} 未定义`;
        if (target === 'pair') {
            if (id === 138 || id === 139) {
                if (!def.fieldNames.includes('ChangeRange')) return `配对条件 ${id} 缺少 ChangeRange 字段`;
                return null;
            }
            if (id === 209) {
                if (!def.fieldNames.includes('ChangeRangeAll')) return `配对条件 ${id} 缺少 ChangeRangeAll 字段`;
                return null;
            }
            if (id === 159) {
                if (!def.fieldNames.includes('Trip')) return `配对条件 ${id} 缺少 Trip 字段`;
                return null;
            }
            if (id === 491 || id === 496 || id === 497) {
                const effect = def.effects.find((e) => e.method === 'ChangeFactionRep');
                if (!effect) return `配对条件 ${id} 缺少 ChangeFactionRep 效果`;
                const delta = Number(effect.params[0]);
                if (!Number.isFinite(delta) || delta === 0) return `配对条件 ${id} 的 ChangeFactionRep 参数无效`;
                return null;
            }
            return `配对条件 ${id} 尚未结算`;
        }
        if (id === 155) {
            if (!def.fieldNames.includes('JustMoved')) return `条件 ${id} 缺少 JustMoved 字段`;
            return null;
        }
        if (id === 142) {
            if (!def.fieldNames.includes('ExitBattle')) return `条件 ${id} 缺少 ExitBattle 字段`;
            return null;
        }
        if (def.fieldNames.includes('KnockDown')) {
            for (const field of def.fieldNames) {
                if (!field || field === 'KnockDown') continue;
                if (isStatModifierField(field)) continue;
                if (field === 'JustMoved') continue;
                if (FIELDS_ABSENT_ON_CREATURE.has(field)) continue;
                const supportedImmediate = new Set([...SUPPORTED_CREATURE_IMMEDIATE_FIELDS, 'm_fMorale', 'Threat', 'AddRecipe']);
                if (!supportedImmediate.has(field)) return `条件 ${id} 字段 ${field} 未结算`;
            }
            for (const effect of def.effects) {
                if (!['SetImmunity', 'ChainCondition', 'ArmorWound'].includes(effect.method))
                    return `条件 ${id} 效果 ${effect.method} 未结算`;
            }
            return null;
        }
        const supportedImmediate = new Set([...SUPPORTED_CREATURE_IMMEDIATE_FIELDS, 'm_fMorale', 'Threat', 'AddRecipe']);
        for (const effect of def.effects) {
            if (!['SetImmunity', 'ChainCondition', 'ArmorWound'].includes(effect.method))
                return `条件 ${id} 效果 ${effect.method} 未结算`;
        }
        for (const field of def.fieldNames) {
            if (!field) continue;
            if (field === 'JustMoved') continue;
            if (isStatModifierField(field)) continue;
            if (supportedImmediate.has(field)) continue;
            if (FIELDS_ABSENT_ON_CREATURE.has(field)) continue;
            return `条件 ${id} 字段 ${field} 未结算`;
        }
        return null;
    }

    private syncActorCover(actor: BattleActor): void {
        actor.cover = actor.conditions.includes(137) ? (this.battle?.cover ?? 0) : 0;
    }

    private applyBattlePairChangeRange(battle: BattleState, targetPair: BattleState['pairs'][number],
        delta: number): { rangeBefore: number; rangeAfter: number; removed137: string[] } {
        const rangeBefore = targetPair.range;
        const removed137: string[] = [];
        const remove137 = (id: string): void => {
            if (id === 'player') {
                if (this.hasCondition(137)) {
                    this.rawRemove(137);
                    this.recomputeStats();
                    removed137.push('player');
                }
                return;
            }
            const c = this.ai.creatures.find((v) => `ai:${v.id}` === id);
            if (c) {
                const at = c.conditions.indexOf(137);
                if (at >= 0) {
                    c.conditions.splice(at, 1);
                    delete c.conditionStartMs[137];
                    removed137.push(id);
                }
            }
        };
        let next = rangeBefore + delta;
        const fromActor = battle.combatants.find((a) => a.id === targetPair.us);
        const fromTarget = battle.combatants.find((a) => a.id === targetPair.them);
        if (next <= 0) {
            next = 0;
            if (fromActor && fromTarget && fromActor.faction !== fromTarget.faction) {
                remove137(targetPair.us);
                remove137(targetPair.them);
            }
        }
        targetPair.range = next;
        const inverse = battle.pairs.find((p) => p.us === targetPair.them && p.them === targetPair.us);
        if (inverse) inverse.range = next;
        return { rangeBefore, rangeAfter: next, removed137 };
    }

    private applyTripKnockdown(actorId: string, nowMs: number,
        rng: () => number = Math.random): { added: number[]; message: string } {
        const a = this.applyCombatConditionRaw(actorId, 143, nowMs, rng);
        const b = this.applyCombatConditionRaw(actorId, 147, nowMs, rng);
        const name = actorId === 'player' ? this.playerName : (() => {
            const c = this.ai.creatures.find((v) => `ai:${v.id}` === actorId);
            return c ? (this.host.data.creatures.templates.get(c.templateId)?.namePublic || '目标') : '目标';
        })();
        return { added: [...a.added, ...b.added], message: `${name} 被绊倒了！` };
    }

    private applyCombatConditionVector(actorId: string, vec: [number, number, number],
        draw: () => number, nowMs: number): CombatConditionApplication {
        const rawId = vec[0];
        const chanceType = vec[1];
        const chanceParam = vec[2];
        let success = true;
        let roll: number | null = null;
        let chance: number | null = null;
        if (chanceType === 0) {
            // CHANCE_ALWAYS: no draw, third value ignored by BattleMove.Succeeds.
        } else if (chanceType === 6) {
            roll = draw();
            chance = chanceParam;
            success = roll <= chance;
        } else {
            throw Error(`非致死条件 ${rawId} 的 Succeeds 类型 ${chanceType} 尚未结算`);
        }
        const base = { id: Math.abs(rawId), rawId, chanceType, chance, roll, success,
            targetId: actorId, woundEffects: [] as CombatWoundChange[] };
        if (!success) return { ...base, applied: false, effect: 'chance-failed', added: [], removed: [] };
        const res = this.applyCombatConditionRaw(actorId, rawId, nowMs, draw);
        return { ...base, applied: true, ...res };
    }

    private applyCombatAttackerConditions(actorId: string, conditions: [number, number][],
        draw: () => number, nowMs: number): CombatAttackerConditionApplication[] {
        return conditions.map(([rawId, chance]) => {
            const roll = draw();
            const success = roll < chance;
            const base = { id: Math.abs(rawId), rawId, chance, roll, success,
                targetId: actorId, woundEffects: [] as CombatWoundChange[] };
            if (!success) return { ...base, applied: false, effect: 'chance-failed', added: [], removed: [] };
            const res = this.applyCombatConditionRaw(actorId, rawId, nowMs, draw);
            return { ...base, applied: true, ...res };
        });
    }

    // Creature.ChangeFactionRep called from a player condition effect (e.g.
    // encounter 1348/1357/1360 conditions 507/508/509): the player's faction is
    // template 23 faction 0, so update player standing and faction-0 occupants
    // on the current hex.
    applyConditionFactionRep(params: string[], positive: boolean): void {
        const faction = Number(params[0]);
        let delta = Number(params[1]);
        if (!Number.isFinite(faction) || !Number.isFinite(delta) || delta === 0) return;
        if (!positive) delta = -delta;
        const before = this.playerFactionRep.get(faction) ?? (this.hasCondition(151) ? 0 : -100);
        this.playerFactionRep.set(faction, before + delta);
        for (const c of this.ai.creatures) {
            if (c.col !== this.currentHex.col || c.row !== this.currentHex.row || c.faction !== 0) continue;
            const rep = c.factionRep.get(faction) ?? (c.conditions.includes(151) ? 0 : -100);
            c.factionRep.set(faction, rep + delta);
        }
    }

    private applyCombatFactionRepCondition(pair: BattleState['pairs'][number], id: number,
        battle: BattleState, nowMs: number, rng: () => number = Math.random): {
        targetId: string; targetFaction: number; actorFaction: number; delta: number;
        before: number; after: number; affected: string[]; condition504Added: boolean;
    } {
        const data = this.host.data;
        const def = data.conditions.get(id);
        const effect = def?.effects.find((e) => e.method === 'ChangeFactionRep');
        if (!effect) throw Error(`配对条件 ${id} 缺少 ChangeFactionRep 效果`);
        const delta = Number(effect.params[0]);
        if (!Number.isFinite(delta) || delta === 0) throw Error(`配对条件 ${id} 的 ChangeFactionRep 参数无效`);
        const actor = battle.combatants.find((a) => a.id === pair.us);
        const target = battle.combatants.find((a) => a.id === pair.them);
        if (!actor || !target) throw Error('ChangeFactionRep 配对角色不存在');
        const actorFaction = actor.faction;
        const targetFaction = target.faction;
        const affected: string[] = [];
        let before: number;
        let after: number;
        const repOf = (conditions: number[], map: Map<number, number>): number =>
            map.get(actorFaction) ?? (conditions.includes(151) ? 0 : -100);
        if (pair.them === 'player') {
            before = this.playerFactionRep.get(actorFaction) ?? (this.hasCondition(151) ? 0 : -100);
            after = before + delta;
            this.playerFactionRep.set(actorFaction, after);
            affected.push('player');
            for (const c of this.ai.creatures) {
                if (c.col !== this.currentHex.col || c.row !== this.currentHex.row || c.faction !== targetFaction) continue;
                const b = repOf(c.conditions, c.factionRep);
                c.factionRep.set(actorFaction, b + delta);
                affected.push(`ai:${c.id}`);
            }
        } else {
            const targetCreature = this.ai.creatures.find((v) => `ai:${v.id}` === pair.them);
            if (!targetCreature) throw Error('ChangeFactionRep 目标 AI 不存在');
            before = repOf(targetCreature.conditions, targetCreature.factionRep);
            after = before + delta;
            for (const c of this.ai.creatures) {
                if (c.col !== targetCreature.col || c.row !== targetCreature.row || c.faction !== targetCreature.faction) continue;
                const b = repOf(c.conditions, c.factionRep);
                c.factionRep.set(actorFaction, b + delta);
                affected.push(`ai:${c.id}`);
            }
        }
        let condition504Added = false;
        if (pair.them === 'player' && pair.usSpotted === true && pair.us !== 'player') {
            const actorCreature = this.ai.creatures.find((v) => `ai:${v.id}` === pair.us);
            if (actorCreature && !actorCreature.conditions.includes(504)) {
                const res = this.applyCombatConditionToAi(actorCreature, 504, nowMs, rng);
                condition504Added = res.added.includes(504);
            }
        }
        return { targetId: pair.them, targetFaction, actorFaction, delta, before, after, affected, condition504Added };
    }

    runCombatTransactionMovement(actor: 'player' | number, moveId: string, rolls: RollInput = [],
        options: { opponentMoveId?: string; fault?: 'apply-throw' | 'validate-fail'; suppressRecord?: boolean; skipAvailabilityCheck?: boolean } = {}): {
        record: CombatTransactionRecord; movement: BattleLastMovement | null;
    } {
        type MovementValue = {
            actorId: string; targetId: string; creatureId: number | null;
            move: BattleMoveDef; pair: BattleState['pairs'][number];
            us: BattleActor; them: BattleActor;
            opponentMoveId: string | null; opponentMoveAssumed: boolean; opponentEngages: boolean;
            movement: BattleLastMovement | null;
            messages: { text: string; color?: number }[]; unsupported: string[];
        };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const messagesBefore = this.messages.length;
        const coreBefore = this.combatCoreFingerprint();
        const result = runCombatTransaction<MovementValue>({
            kind: 'battle-movement', action: `${actor}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行移动事务' };
                const data = this.host.data;
                const move = data.battleMoves.find((m) => m.id === moveId);
                if (!move) return { ok: false, reason: '战斗行动 XML 未定义' };
                if (!isSupportedMovementMove(moveId))
                    return { ok: false, reason: `阶段十二移动行动 ${moveId} 未启用` };
                const groups = move.groups;
                const allowedGroups = new Set(['approach', 'fallBack', 'retreat', 'position', 'passive']);
                const positionalMoves = new Set(['90.40', '90.70', '90.34', '90.32', '90.42']);
                if (groups.length === 0 || !groups.every((g) => allowedGroups.has(g)) ||
                    groups.some((g) => (g === 'position' || g === 'passive') && !positionalMoves.has(moveId)))
                    return { ok: false, reason: `阶段十二仅结算接近/后退/撤退/位置/被动移动行动，行动 ${moveId} 分组 ${groups.join(',') || '无'} 未启用` };
                if (battle.combatants.length !== 2)
                    return { ok: false, reason: '阶段十二仅支持单一对手的移动范围变更' };
                const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
                const pair = battle.pairs.find((p) => p.us === actorId);
                const us = battle.combatants.find((a) => a.id === actorId);
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!pair || !us || !them)
                    return { ok: false, reason: '移动行动者与目标配对不存在' };
                const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
                if (!inverse) return { ok: false, reason: '移动配对缺少反向 CombatPair' };
                if (pair.usSpotted == null || pair.themSpotted == null)
                    return { ok: false, reason: 'CombatPair 视野标志未解析' };
                if (this.host.alive === false) return { ok: false, reason: '玩家已死亡，不能执行移动' };
                if (this.asleep) return { ok: false, reason: '玩家睡眠中不能执行移动' };
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return { ok: false, reason: `玩家已处于致命状态(${playerFatal.join(',')})，不能执行移动` };
                if (!(this.host.vitals.blood > 0))
                    return { ok: false, reason: '玩家生命体征异常，不能执行移动' };
                if (actorId !== 'player') {
                    const c = this.ai.creatures.find((v) => `ai:${v.id}` === actorId);
                    if (!c) return { ok: false, reason: 'AI 移动者不存在' };
                    if (c.asleep) return { ok: false, reason: 'AI 睡眠中不能执行移动' };
                    const fatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                    if (fatal.length > 0)
                        return { ok: false, reason: `AI 已处于致命状态(${fatal.join(',')})，不能执行移动` };
                    if (!(c.vitals.blood > 0)) return { ok: false, reason: 'AI 生命体征异常，不能执行移动' };
                } else {
                    const targetId = pair.them;
                    const c = this.ai.creatures.find((v) => `ai:${v.id}` === targetId);
                    if (!c) return { ok: false, reason: '目标不是真实同格 AI 生物' };
                    if (c.asleep) return { ok: false, reason: 'AI 目标睡眠中的移动结算尚未启用' };
                    const fatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                    if (fatal.length > 0)
                        return { ok: false, reason: `AI 目标已处于致命状态(${fatal.join(',')})，不能执行移动` };
                    if (!(c.vitals.blood > 0)) return { ok: false, reason: 'AI 目标生命体征异常，不能执行移动' };
                }
                if (move.chanceType[1] !== 0 && move.chanceType[1] !== 7)
                    return { ok: false, reason: `阶段十二移动行动仅结算总是成功或 CheckRetreat 判定(${move.chanceType[1]})` };
                const allVectors = [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vPairConditions, ...move.consequences.vUsFailConditions,
                    ...move.consequences.vThemFailConditions, ...move.consequences.vPairFailConditions];
                for (const vec of allVectors) {
                    if (!data.conditions.has(Math.abs(vec[0])))
                        return { ok: false, reason: `行动引用的条件 ${Math.abs(vec[0])} 未定义` };
                }
                const selfVectors = [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vUsFailConditions, ...move.consequences.vThemFailConditions];
                for (const vec of selfVectors) {
                    if (vec[1] !== 0)
                        return { ok: false, reason: `阶段十二移动行动的自身/对方条件 ${vec[0]} 的 Succeeds 分支(${vec[1]})尚未结算` };
                    const issue = this.combatConditionApplicationIssue(vec[0], 'actor');
                    if (issue) return { ok: false, reason: `阶段二十二移动条件 ${vec[0]} 未结算: ${issue}` };
                }
                const pairIds = new Set([138, 139, 209, 159, 491, 496, 497]);
                const pairVectors = [...move.consequences.vPairConditions, ...move.consequences.vPairFailConditions];
                for (const vec of pairVectors) {
                    if (vec[0] <= 0 || !pairIds.has(vec[0]))
                        return { ok: false, reason: `阶段二十二移动仅结算配对条件 138/139/209/159/491/496/497，条件 ${vec[0]} 尚未结算` };
                    const issue = this.combatConditionApplicationIssue(vec[0], 'pair');
                    if (issue) return { ok: false, reason: `阶段二十二移动配对条件 ${vec[0]} 未结算: ${issue}` };
                    const allowedChance = vec[0] === 159 ? [0, 3, 4, 6] :
                        (vec[0] === 491 || vec[0] === 496 || vec[0] === 497) ? [0] : [0, 6, 7];
                    if (!allowedChance.includes(vec[1]))
                        return { ok: false, reason: `移动配对条件 ${vec[0]} 的 Succeeds 分支(${vec[1]})尚未结算` };
                }
                if (pairVectors.length === 0 && !['90.40', '90.70', '90.34', '90.32'].includes(moveId))
                    return { ok: false, reason: '阶段二十二移动行动必须包含至少一个配对条件（ChangeRange/Trip/ChangeFactionRep）' };
                let opponentMove: BattleMoveDef | null = null;
                let opponentMoveAssumed = false;
                if (options.opponentMoveId != null) {
                    opponentMove = data.battleMoves.find((m) => m.id === options.opponentMoveId) ?? null;
                    if (!opponentMove)
                        return { ok: false, reason: `假设对手行动 ${options.opponentMoveId} 未定义` };
                    opponentMoveAssumed = true;
                } else if (them.moveId) {
                    opponentMove = data.battleMoves.find((m) => m.id === them.moveId) ?? null;
                    if (!opponentMove) return { ok: false, reason: `对手当前行动 ${them.moveId} 未定义` };
                }
                const opponentEngages = !!opponentMove &&
                    opponentMove.groups.some((g) => g === 'approach' || g === 'offense' || g === 'position');
                const syncClone = (source: BattleActor, clone: BattleActor): string | null => {
                    if (clone.id === 'player') {
                        this.syncBattlePlayerActor(clone);
                        return null;
                    }
                    const cc = this.ai.creatures.find((v) => `ai:${v.id}` === clone.id);
                    if (!cc) return 'AI 演员不存在';
                    this.syncBattleActorFromCreature(clone, cc);
                    return null;
                };
                const usClone: BattleActor = { ...us, conditions: [...us.conditions] };
                const themClone: BattleActor = { ...them, conditions: [...them.conditions] };
                const usErr = syncClone(us, usClone);
                if (usErr) return { ok: false, reason: usErr };
                const themErr = syncClone(them, themClone);
                if (themErr) return { ok: false, reason: themErr };
                const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
                const effectivePair = effectiveBattle.pairs.find((p) => p.us === pair.us && p.them === pair.them)!;
                const pairClone = { ...effectivePair };
                const availabilityBattle: BattleState = {
                    ...effectiveBattle,
                    combatants: effectiveBattle.combatants.map((a) => a.id === usClone.id ? usClone :
                        a.id === themClone.id ? themClone : a),
                    pairs: effectiveBattle.pairs.map((p) => p === effectivePair ? pairClone : p),
                };
                if (!options.skipAvailabilityCheck) {
                    const availability = checkBattleMoveAvailability(availabilityBattle, pairClone, move);
                    if (availability.status !== 'available')
                        return { ok: false, reason: `移动行动不可用: ${availability.reason}`,
                            detail: { availability } };
                }
                return { ok: true, value: {
                    actorId, targetId: pair.them, creatureId: typeof actor === 'number' ? actor : null,
                    move, pair, us, them, opponentMoveId: opponentMove?.id ?? null,
                    opponentMoveAssumed, opponentEngages,
                    movement: null, messages: [], unsupported: [],
                } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const pair = value.pair;
                const us = value.us;
                const them = value.them;
                const move = value.move;
                const data = this.host.data;
                const allRolls: number[] = [];
                const draw = () => { const v = txRng(); allRolls.push(v); return v; };
                if (isProductionRng(txRng)) markProductionRng(draw);
                const nowMs = this.host.gameNowMs?.() ?? 0;
                const actorCreature = value.actorId === 'player' ? null :
                    this.ai.creatures.find((v) => `ai:${v.id}` === value.actorId)!;
                const syncActor = (id: string): void => {
                    const actor = battle.combatants.find((a) => a.id === id);
                    if (!actor) return;
                    if (id === 'player') this.syncBattlePlayerActor(actor);
                    else {
                        const cc = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                        if (cc) this.syncBattleActorFromCreature(actor, cc);
                    }
                };
                syncActor(value.actorId);
                syncActor(value.targetId);
                this.syncBattlePairSight(battle);
                const pairRangesBefore = battle.pairs.map((p) => p.range);
                const rangeBefore = pair.range;
                const sleepDebtBefore = value.actorId === 'player' ? this.sleepDebt : actorCreature!.sleepDebt;
                const removedCondition137: string[] = [];
                const remove137 = (id: string): void => {
                    if (id === 'player') {
                        if (this.hasCondition(137)) {
                            this.rawRemove(137);
                            this.recomputeStats();
                            removedCondition137.push('player');
                        }
                        return;
                    }
                    const cc = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                    if (cc) {
                        const at = cc.conditions.indexOf(137);
                        if (at >= 0) {
                            cc.conditions.splice(at, 1);
                            delete cc.conditionStartMs[137];
                            removedCondition137.push(id);
                        }
                    }
                };
                const changeRange = (targetPair: BattleState['pairs'][number], delta: number): void => {
                    const fromActor = battle.combatants.find((a) => a.id === targetPair.us);
                    const fromTarget = battle.combatants.find((a) => a.id === targetPair.them);
                    let next = targetPair.range + delta;
                    if (next <= 0) {
                        next = 0;
                        if (fromActor && fromTarget && fromActor.faction !== fromTarget.faction) {
                            remove137(targetPair.us);
                            remove137(targetPair.them);
                        }
                    }
                    targetPair.range = next;
                    const inv = battle.pairs.find((p) => p.us === targetPair.them && p.them === targetPair.us);
                    if (inv) inv.range = next;
                };
                const retreatCheck = (): { chance: number | null; roll: number; success: boolean } => {
                    const roll = draw();
                    const raw = retreatChance({
                        range: pair.range, min: battle.tile.minRange, max: battle.tile.maxRange,
                        actorMoves: us.movesPerTurn, opponentMoves: them.movesPerTurn,
                        opponentEngages: value.opponentEngages,
                        opponentSpottedActor: pair.usSpotted === true,
                        opponentConditions: new Set(them.conditions),
                        actorConditions: new Set(us.conditions),
                    });
                    const finite = Number.isFinite(raw);
                    return { chance: finite ? raw : null, roll, success: finite && roll < raw };
                };
                const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
                const outcome = evaluateBattleMoveSuccess({
                    move, pair, us, them, battle, tileLight,
                    precip: this.weather?.bPrecip ?? false, rng: draw,
                    opponentEngages: value.opponentEngages,
                });
                if (!outcome.supported) throw Error(outcome.reason);
                const usVecs = outcome.success ? move.consequences.vUsConditions : move.consequences.vUsFailConditions;
                const themVecs = outcome.success ? move.consequences.vThemConditions : move.consequences.vThemFailConditions;
                const pairVecs = outcome.success ? move.consequences.vPairConditions : move.consequences.vPairFailConditions;
                const usApplied = usVecs.map((v) => this.applyCombatConditionVector(value.actorId, v, draw, nowMs));
                const themApplied = themVecs.map((v) => this.applyCombatConditionVector(value.targetId, v, draw, nowMs));
                syncActor(value.actorId);
                syncActor(value.targetId);
                const pairConditions: BattleMovementPairCondition[] = [];
                for (const vec of pairVecs) {
                    const id = vec[0];
                    let success = true;
                    let roll: number | null = null;
                    let chance: number | null = null;
                    if (vec[1] === 6) {
                        roll = draw();
                        chance = vec[2];
                        success = roll <= chance;
                    } else if (vec[1] === 7) {
                        const retreat = retreatCheck();
                        roll = retreat.roll;
                        chance = retreat.chance;
                        success = retreat.success;
                    } else if (vec[1] === 3 || vec[1] === 4) {
                        roll = draw();
                        const trip = previewTripCheck({
                            ground: battle.ground, multiplier: vec[1] === 4 ? vec[2] : 1,
                            actorConditions: us.conditions, roll,
                        });
                        chance = trip.chance;
                        success = trip.trip;
                    }
                    const allRangesBefore = battle.pairs.map((p) => p.range);
                    const before = pair.range;
                    let applied = false;
                    let detail: unknown = undefined;
                    if (success) {
                        if (id === 138) changeRange(pair, -1);
                        else if (id === 139) changeRange(pair, +1);
                        else if (id === 209) {
                            for (const p of battle.pairs.filter((x) => x.us === value.actorId)) changeRange(p, +1);
                        } else if (id === 159) {
                            const trip = this.applyTripKnockdown(value.actorId, nowMs, draw);
                            detail = { knockedDown: value.actorId, added: trip.added, message: trip.message };
                            value.messages.push({ text: trip.message, color: COLORS.bad });
                            syncActor(value.actorId);
                        } else if (id === 491 || id === 496 || id === 497) {
                            detail = this.applyCombatFactionRepCondition(pair, id, battle, nowMs, draw);
                            syncActor(value.actorId);
                            syncActor(value.targetId);
                        }
                        applied = true;
                    }
                    const effect: BattleMovementPairCondition['effect'] = id === 138 ? 'approach' :
                        id === 139 ? 'retreat' : id === 209 ? 'change-range-all' :
                        id === 159 ? 'trip' : (id === 491 || id === 496 || id === 497) ? 'faction-rep' : 'none';
                    pairConditions.push({
                        id, chanceType: vec[1], chance, roll, success, applied, effect,
                        rangeBefore: before, rangeAfter: pair.range,
                        allRangesBefore, allRangesAfter: battle.pairs.map((p) => p.range),
                        ...(detail !== undefined ? { detail } : {}),
                    });
                }
                syncActor(value.actorId);
                syncActor(value.targetId);
                const rangeAfterForRecord = pair.range;
                const pairRangesAfterForRecord = battle.pairs.map((p) => p.range);
                const exitRequested: string[] = [];
                for (const a of usApplied) if (a.applied && a.id === 142) exitRequested.push(value.actorId);
                for (const a of themApplied) if (a.applied && a.id === 142) exitRequested.push(value.targetId);
                const exitActors = [...new Set(exitRequested)].filter((id) =>
                    battle.combatants.some((a) => a.id === id));
                let exitBattle: BattleLastMovement['exitBattle'] = null;
                if (exitActors.length > 0) {
                    const postCombatIds = [...data.conditions.values()]
                        .filter((d) => d.removePostCombat).map((d) => d.id).sort((a, b) => a - b);
                    const cleanupActor = (id: string, teleport: boolean): {
                        actorId: string; teleportedTo: { x: number; y: number } | null;
                        removedPostCombat: number[]; removed506: boolean;
                    } => {
                        const removedPostCombat: number[] = [];
                        let removed506 = false;
                        if (id === 'player') {
                            if (this.host.worldAddCondition) this.host.worldAddCondition(376, draw);
                            else this.rawAdd(376);
                            for (const cid of postCombatIds) {
                                let guard = 0;
                                while (this.hasCondition(cid) && guard++ < 16) {
                                    if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(cid, draw);
                                    else this.rawRemove(cid);
                                }
                                if (guard > 0) removedPostCombat.push(cid);
                            }
                            this.recomputeStats();
                        } else {
                            const c = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                            if (c) {
                                if (!c.conditions.includes(376)) {
                                    c.conditions.push(376);
                                    c.conditionStartMs[376] = nowMs;
                                }
                                for (const cid of postCombatIds) {
                                    if (!c.conditions.includes(cid)) continue;
                                    while (c.conditions.includes(cid)) c.conditions.splice(c.conditions.indexOf(cid), 1);
                                    delete c.conditionStartMs[cid];
                                    removedPostCombat.push(cid);
                                }
                                if (c.conditions.includes(506)) {
                                    while (c.conditions.includes(506)) c.conditions.splice(c.conditions.indexOf(506), 1);
                                    delete c.conditionStartMs[506];
                                    removed506 = true;
                                }
                            }
                        }
                        let teleportedTo: { x: number; y: number } | null = null;
                        if (teleport) {
                            // DM.TeleportRange draws over the full GetHexRing array
                            // (out-of-bounds slots are null and skipped by the scan).
                            const ring = getHexRing(this.grid,
                                { x: this.currentHex.col, y: this.currentHex.row }, 1);
                            const canLand = (tile: HexTile | null): boolean => {
                                if (!tile) return false;
                                if (id === 'player') return tile.type.passable;
                                const c = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                                return c ? this.ai.canCreatureEnter(c, tile) : false;
                            };
                            if (ring.length > 0) {
                                let idx = Math.floor(draw() * ring.length);
                                if (idx >= ring.length) idx = ring.length - 1;
                                if (idx < 0) idx = 0;
                                let chosen = ring[idx];
                                let guard = 0;
                                while (guard < ring.length) {
                                    if (canLand(chosen) && chosen !== this.currentHex) break;
                                    idx = (idx + 1) % ring.length;
                                    chosen = ring[idx];
                                    guard++;
                                }
                                if (chosen && canLand(chosen) && chosen !== this.currentHex) {
                                    if (id === 'player') {
                                        this.alignPlayerToHex(chosen, draw);
                                        this.centerCameraOnHex(chosen);
                                        teleportedTo = { x: chosen.col, y: chosen.row };
                                    } else {
                                        const c = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                                        if (c) {
                                            const oldTile = this.grid.getTile(c.col, c.row);
                                            c.col = chosen.col;
                                            c.row = chosen.row;
                                            this.ai.alignCreatureToTile(c, oldTile, chosen, nowMs);
                                            teleportedTo = { x: chosen.col, y: chosen.row };
                                        }
                                    }
                                }
                            }
                        }
                        const actor = battle.combatants.find((a) => a.id === id);
                        if (actor) {
                            actor.exitBattle = 0;
                            actor.moveId = null;
                            actor.targetId = null;
                            actor.moveLastId = null;
                            actor.targetLastId = null;
                        }
                        return { actorId: id, teleportedTo, removedPostCombat, removed506 };
                    };
                    const remaining = battle.combatants.filter((a) => !exitActors.includes(a.id));
                    const cleanupOrder = [...exitActors, ...remaining.map((a) => a.id)];
                    const actions = cleanupOrder.map((id) => cleanupActor(id, exitActors.includes(id)));
                    if (remaining.length <= 1) {
                        battle.combatants.splice(0, battle.combatants.length);
                        battle.pairs.splice(0, battle.pairs.length);
                        this.battle = null;
                        if (this.blocked && this.blocked.kind === 'combat') this.blocked = null;
                        this.battleEntry = null;
                    } else {
                        battle.combatants.splice(0, battle.combatants.length, ...remaining);
                        const keptPairs = battle.pairs.filter((p) => !exitActors.includes(p.us) && !exitActors.includes(p.them));
                        battle.pairs.splice(0, battle.pairs.length, ...keptPairs);
                    }
                    const oldBattleClosed = this.battle === null;
                    let landingEncounter: NonNullable<NonNullable<BattleLastMovement['exitBattle']>['landingEncounter']> | null = null;
                    const playerTeleport = actions.find((a) => a.actorId === 'player' && a.teleportedTo != null);
                    if (oldBattleClosed && playerTeleport) {
                        const landing = this.encounterCheck(this.currentHex, false, true, draw);
                        if (landing.contactFailure) {
                            const reason = landing.reason ?? '未知原因';
                            if (reason.startsWith('同格接触无法由当前正式战斗响应处理：')) {
                                throw Error(`撤退落点 (${this.currentHex.col},${this.currentHex.row}) 遭遇未结算: ${reason}`);
                            }
                            throw Error(`撤退落点遭遇未结算: ${reason}`);
                        }
                        const newBattle = this.battle !== null && this.battle !== battle ? this.battle : null;
                        if (newBattle) {
                            const capability = this.battleExchangeCapabilityIssue(newBattle);
                            if (capability) {
                                const actors = newBattle.combatants.map((a) => a.id).join(', ');
                                throw Error(`撤退落点 (${this.currentHex.col},${this.currentHex.row}) 新战斗无法由当前正式战斗响应处理：参与者 [${actors}]；${capability}`);
                            }
                        }
                        if (this.blocked && !(this.blocked.kind === 'combat' && newBattle)) {
                            const b = this.blocked;
                            const enc = b.encounterId ? this.host.data.encounters.get(b.encounterId) : undefined;
                            const triggerIds = (b.triggerIds ?? []).join(',') || '无';
                            const encounterIds = (b.encounterIds ?? []).join(',') || '无';
                            const name = b.name || enc?.name || '';
                            throw Error(`撤退落点触发未结算阻断: 落点 (${this.currentHex.col},${this.currentHex.row}) 触发器 #${triggerIds} 遭遇 #${b.encounterId ?? 0} [${encounterIds}]「${name}」；原因: ${b.reason ?? (name || '未结算阻断')}`);
                        }
                        landingEncounter = {
                            contactFailure: false,
                            battleCreated: newBattle !== null,
                            encounterId: this.blocked?.encounterId ?? 0,
                            blockedKind: this.blocked?.kind ?? null,
                            battleActorIds: newBattle ? newBattle.combatants.map((a) => a.id) : [],
                        };
                    }
                    exitBattle = { actorIds: exitActors, actions, battleClosed: oldBattleClosed,
                        landingEncounter };
                }
                const oldBattleStillActive = this.battle === battle;
                syncActor(value.actorId);
                syncActor(value.targetId);
                const actingActor = oldBattleStillActive
                    ? this.battle?.combatants.find((a) => a.id === value.actorId) : undefined;
                if (actingActor) this.syncActorCover(actingActor);
                const fatigueApplied = move.fatigue * us.fatigueModifier;
                if (value.actorId === 'player') this.sleepDebt = sleepDebtBefore + fatigueApplied;
                else actorCreature!.sleepDebt = sleepDebtBefore + fatigueApplied;
                const actingNow = oldBattleStillActive
                    ? this.battle?.combatants.find((a) => a.id === value.actorId) : undefined;
                if (actingNow) {
                    actingNow.moveLastId = moveId;
                    actingNow.targetLastId = value.targetId;
                }
                syncActor(value.actorId);
                syncActor(value.targetId);
                if (oldBattleStillActive && this.battle) this.syncBattlePairSight(this.battle);
                const movement: BattleLastMovement = {
                    actorId: value.actorId, targetId: value.targetId, moveId,
                    creatureId: value.creatureId, groups: [...move.groups],
                    success: outcome.success, branch: outcome.branch,
                    chanceType: [...outcome.chanceType] as [number, number, number],
                    chance: outcome.chance, checkRolls: [...outcome.rolls], rolls: allRolls,
                    draws: allRolls.length, opponentMoveId: value.opponentMoveId,
                    opponentMoveAssumed: value.opponentMoveAssumed, opponentEngages: value.opponentEngages,
                    pairConditions,
                    usConditionsDeferred: [],
                    themConditionsDeferred: [],
                    usConditionsApplied: usApplied,
                    themConditionsApplied: themApplied,
                    usFailConditionsDeferred: [],
                    themFailConditionsDeferred: [],
                    fatigue: { base: move.fatigue, modifier: us.fatigueModifier, applied: fatigueApplied,
                        sleepDebtBefore, sleepDebtAfter: value.actorId === 'player' ? this.sleepDebt : actorCreature!.sleepDebt },
                    rangeBefore, rangeAfter: rangeAfterForRecord,
                    pairRangesBefore, pairRangesAfter: pairRangesAfterForRecord,
                    removedCondition137, ...(exitBattle ? { exitBattle } : {}),
                    messages: value.messages, unsupported: value.unsupported,
                };
                value.movement = movement;
                this.battleLastMovement = movement;
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!value.movement) return '未记录移动结果';
                const movement = value.movement;
                if (this.battleLastMovement !== movement) return 'battleLastMovement 未写入';
                const exitInfo = movement.exitBattle ?? null;
                const battle = this.battle;
                if (exitInfo) {
                    if (!exitInfo.battleClosed) return '退出动作后旧战场未关闭';
                    const landing = exitInfo.landingEncounter ?? null;
                    if (landing?.battleCreated) {
                        if (!battle) return '撤退落点新战斗未创建';
                        if (!this.blocked || this.blocked.kind !== 'combat') return '撤退落点新战斗阻断未设置';
                        if (!this.battleEntry) return '撤退落点新战斗入口未记录';
                        if (this.blocked.encounterId !== landing.encounterId)
                            return '撤退落点新战斗遭遇记录不一致';
                        if (JSON.stringify(battle.combatants.map((a) => a.id)) !== JSON.stringify(landing.battleActorIds))
                            return '撤退落点新战斗角色与记录不一致';
                    } else {
                        if (battle) return '撤退退出后战场未关闭';
                        if (this.blocked) return '撤退退出后存在未结算阻断';
                        if (this.battleEntry !== null) return '撤退退出后 battleEntry 未清除';
                    }
                    if (!this.hasCondition(376)) return '撤退退出后玩家未获得条件 376';
                    for (const action of exitInfo.actions) {
                        if (action.actorId === 'player') {
                            for (const cid of action.removedPostCombat)
                                if (this.hasCondition(cid)) return `撤退退出后玩家仍保留战后移除条件 ${cid}`;
                            if (action.teleportedTo) {
                                if (this.currentHex.col !== action.teleportedTo.x ||
                                    this.currentHex.row !== action.teleportedTo.y)
                                    return '撤退传送后玩家坐标与记录不一致';
                            }
                        } else {
                            const c = this.ai.creatures.find((v) => `ai:${v.id}` === action.actorId);
                            if (!c) return `撤退退出后 AI ${action.actorId} 不存在`;
                            if (!c.conditions.includes(376)) return `撤退退出后 AI ${c.id} 未获得条件 376`;
                            if (c.conditions.includes(506)) return `撤退退出后 AI ${c.id} 未移除 506`;
                            for (const cid of action.removedPostCombat)
                                if (c.conditions.includes(cid)) return `撤退退出后 AI 仍保留战后移除条件 ${cid}`;
                            if (action.teleportedTo &&
                                (c.col !== action.teleportedTo.x || c.row !== action.teleportedTo.y))
                                return '撤退传送后 AI 坐标与记录不一致';
                        }
                    }
                    if (battle) {
                        if (battle.pairs.some((p) => !Number.isFinite(p.range) || p.range < 0))
                            return '移动后配对距离无效';
                        const playerActor = battle.combatants.find((a) => a.id === 'player');
                        const expectedPlayerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                        if (playerActor && (JSON.stringify(playerActor.conditions) !== JSON.stringify(expectedPlayerConds) ||
                            playerActor.asleep !== this.asleep)) return '玩家 BattleActor 未同步';
                        for (const c of this.ai.creatures) {
                            const aa = battle.combatants.find((a) => a.id === `ai:${c.id}`);
                            if (!aa) continue;
                            if (JSON.stringify(aa.conditions) !== JSON.stringify(c.conditions) ||
                                aa.asleep !== c.asleep) return 'AI BattleActor 未同步';
                        }
                    }
                } else {
                    if (!battle) return '战场丢失';
                    const pairNow = battle.pairs.find((p) => p.us === movement.actorId && p.them === movement.targetId);
                    if (pairNow) {
                        if (pairNow.range !== movement.rangeAfter) return '配对距离与记录不一致';
                        const inverse = battle.pairs.find((p) => p.us === movement.targetId && p.them === movement.actorId);
                        if (!inverse || inverse.range !== pairNow.range) return '反向配对距离未同步';
                    } else {
                        return '移动配对丢失';
                    }
                    if (battle.pairs.some((p) => !Number.isFinite(p.range) || p.range < 0))
                        return '移动后配对距离无效';
                }
                const fx = movement.fatigue;
                if (movement.actorId === 'player') {
                    if (this.sleepDebt !== fx.sleepDebtBefore + fx.applied) return '玩家疲劳睡眠债不一致';
                } else {
                    const c = this.ai.creatures.find((v) => `ai:${v.id}` === movement.actorId);
                    if (!c || c.sleepDebt !== fx.sleepDebtBefore + fx.applied) return 'AI 疲劳睡眠债不一致';
                }
                if (battle && !exitInfo) {
                    const playerActor = battle.combatants.find((a) => a.id === 'player');
                    const expectedPlayerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                    if (playerActor && (JSON.stringify(playerActor.conditions) !== JSON.stringify(expectedPlayerConds) ||
                        playerActor.asleep !== this.asleep)) return '玩家 BattleActor 未同步';
                    for (const c of this.ai.creatures) {
                        const aa = battle.combatants.find((a) => a.id === `ai:${c.id}`);
                        if (!aa) continue;
                        if (JSON.stringify(aa.conditions) !== JSON.stringify(c.conditions) ||
                            aa.asleep !== c.asleep) return 'AI BattleActor 未同步';
                    }
                    const actorNow = battle.combatants.find((a) => a.id === movement.actorId);
                    if (!actorNow || actorNow.moveLastId !== movement.moveId ||
                        actorNow.targetLastId !== movement.targetId)
                        return '移动 moveLast/targetLast 未记录';
                    const expectedCover = actorNow.conditions.includes(137) ? battle.cover : 0;
                    if (Math.abs(actorNow.cover - expectedCover) > 1e-9)
                        return '移动后 BattleActor.cover 未同步';
                }
                if (this.host.alive === false) return '玩家在移动中死亡';
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0) return `玩家出现致命状态(${playerFatal.join(',')})`;
                for (const c of this.ai.creatures) {
                    const fatal = c.conditions.filter((id) => this.host.data.conditions.get(id)?.fatal);
                    if (fatal.length > 0) return `AI 出现致命状态(${fatal.join(',')})`;
                }
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
            },
            detail: (value) => ({
                movement: value?.movement ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
                unsupported: value?.unsupported ?? [],
            }),
            commitReason: '提交移动行动：应用自身/对方非致死条件，按 ChangeRange 配对条件 138/139/209 更新双向距离并同步 Actor、疲劳与 moveLast/targetLast',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        return { record: result.record, movement: result.value?.movement ?? null };
    }

    runCombatTransactionBattleExit(actor: 'player' | number, moveId: string, rolls: RollInput = [],
        options: { fault?: 'apply-throw' | 'validate-fail'; suppressRecord?: boolean; skipAvailabilityCheck?: boolean;
            targetId?: string } = {}): {
        record: CombatTransactionRecord; exit: BattleLastExit | null;
    } {
        type ExitValue = {
            actorId: string; targetId: string; creatureId: number | null;
            partial: boolean;
            move: BattleMoveDef; pair: BattleState['pairs'][number];
            us: BattleActor; them: BattleActor;
            exit: BattleLastExit | null;
            messages: { text: string; color?: number }[]; unsupported: string[];
        };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const messagesBefore = this.messages.length;
        const coreBefore = this.combatCoreFingerprint();
        const inventoryBefore = JSON.stringify(this.host.inv.snapshot());
        const woundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const aiBefore = JSON.stringify(this.ai.creatures.map((c) => ({ id: c.id, col: c.col, row: c.row,
            wounds: c.wounds, vitals: c.vitals })));
        const aiConditionsBefore = JSON.stringify(this.ai.creatures.map((c) => ({ id: c.id, conditions: [...c.conditions] })));
        const playerHad376Before = this.hasCondition(376);
        const result = runCombatTransaction<ExitValue>({
            kind: 'battle-exit', action: `${actor}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行非致死战斗退出' };
                const data = this.host.data;
                const move = data.battleMoves.find((m) => m.id === moveId);
                if (!move) return { ok: false, reason: '战斗行动 XML 未定义' };
                if (moveId !== '90.104' && moveId !== '90.7')
                    return { ok: false, reason: `阶段十三仅结算停战/交谈退出行动 90.104/90.7，行动 ${moveId} 未启用` };
                if (move.groups.length === 0 || !move.groups.every((g) => g === 'passive'))
                    return { ok: false, reason: '阶段十三仅结算被动交谈/停战行动（bPassive）' };
                if (battle.combatants.length !== 2 && battle.combatants.length !== 3)
                    return { ok: false, reason: '阶段十三仅支持单一对手的非致死退出；阶段二十八最多支持两个 AI 与单一玩家' };
                if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
                    return { ok: false, reason: 'CombatPair 未覆盖全部战斗者，退出目标不完整' };
                const partial = battle.combatants.length === 3;
                const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
                if (partial && actor === 'player')
                    return { ok: false, reason: '阶段二十八多 AI 战斗暂不支持玩家单独退出' };
                const actorPairs = battle.pairs.filter((p) => p.us === actorId);
                let pair: BattleState['pairs'][number] | undefined;
                if (!partial) {
                    pair = actorPairs[0];
                } else {
                    const requested = options.targetId ?? battle.combatants.find((a) => a.id === actorId)?.targetId ?? null;
                    if (requested) pair = actorPairs.find((p) => p.them === requested);
                    else if (actorPairs.length === 1) pair = actorPairs[0];
                    else {
                        const playerPairs = actorPairs.filter((p) => p.them === 'player');
                        if (playerPairs.length === 1) pair = playerPairs[0];
                        else return { ok: false, reason: '退出目标不唯一：多个 CombatPair 需指定 targetId' };
                    }
                    if (!pair) return { ok: false, reason: '退出目标不存在于行动者的 CombatPair' };
                }
                const us = battle.combatants.find((a) => a.id === actorId);
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!pair || !us || !them)
                    return { ok: false, reason: '退出行动者与目标配对不存在' };
                const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
                if (!inverse) return { ok: false, reason: '退出配对缺少反向 CombatPair' };
                if (pair.usSpotted == null || pair.themSpotted == null)
                    return { ok: false, reason: 'CombatPair 视野标志未解析' };
                if (this.host.alive === false) return { ok: false, reason: '玩家已死亡，不能执行非致死退出' };
                if (this.asleep) return { ok: false, reason: '玩家睡眠中不能执行非致死退出' };
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return { ok: false, reason: `玩家已处于致命状态(${playerFatal.join(',')})，不能执行非致死退出` };
                if (!(this.host.vitals.blood > 0))
                    return { ok: false, reason: '玩家生命体征异常，不能执行非致死退出' };
                const aiId = actorId === 'player' ? pair.them : actorId;
                const c = this.ai.creatures.find((v) => `ai:${v.id}` === aiId);
                if (!c) return { ok: false, reason: '退出目标不是真实同格 AI 生物' };
                if (c.asleep) return { ok: false, reason: 'AI 睡眠中不能执行非致死退出' };
                const aiFatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                if (aiFatal.length > 0)
                    return { ok: false, reason: `AI 已处于致命状态(${aiFatal.join(',')})，不能执行非致死退出` };
                if (!(c.vitals.blood > 0)) return { ok: false, reason: 'AI 生命体征异常，不能执行非致死退出' };
                if (move.chanceType[1] !== 0)
                    return { ok: false, reason: `阶段十三退出行动仅结算总是成功判定(${move.chanceType[1]})` };
                const failVectors = [...move.consequences.vUsFailConditions,
                    ...move.consequences.vThemFailConditions, ...move.consequences.vPairFailConditions];
                if (failVectors.length > 0)
                    return { ok: false, reason: '阶段十三退出行动不结算失败条件数组' };
                const allVectors = [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vPairConditions];
                for (const vec of allVectors) {
                    if (!data.conditions.has(Math.abs(vec[0])))
                        return { ok: false, reason: `行动引用的条件 ${Math.abs(vec[0])} 未定义` };
                }
                const usAllowed = new Set([137, 155, 499, 500]);
                const themAllowed = new Set([499, 500]);
                for (const vec of move.consequences.vUsConditions) {
                    if (vec[1] !== 0 || !usAllowed.has(Math.abs(vec[0])))
                        return { ok: false, reason: `阶段十三退出行动的自身条件 ${vec[0]}(${vec[1]}) 尚未结算` };
                }
                for (const vec of move.consequences.vThemConditions) {
                    if (vec[1] !== 0 || !themAllowed.has(Math.abs(vec[0])))
                        return { ok: false, reason: `阶段十三退出行动的对方条件 ${vec[0]}(${vec[1]}) 尚未结算` };
                }
                for (const vec of move.consequences.vPairConditions) {
                    if (vec[0] !== 496 || vec[1] !== 0)
                        return { ok: false, reason: `阶段十三退出行动的配对条件 ${vec[0]}(${vec[1]}) 尚未结算` };
                }
                const projected = (current: number[], vecs: [number, number, number][]): Set<number> => {
                    const set = new Set(current);
                    for (const vec of vecs) {
                        if (vec[0] > 0) set.add(vec[0]);
                        else if (vec[0] < 0) set.delete(-vec[0]);
                    }
                    return set;
                };
                const playerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                const aiConds = [...c.conditions];
                const actorAfter = projected(actorId === 'player' ? playerConds : aiConds, move.consequences.vUsConditions);
                const targetAfter = projected(actorId === 'player' ? aiConds : playerConds, move.consequences.vThemConditions);
                if (!actorAfter.has(500) || !targetAfter.has(500))
                    return { ok: false, reason: '阶段十三仅结算双方获得条件 500 的非致死退出行动' };
                const syncClone = (source: BattleActor, clone: BattleActor): string | null => {
                    if (clone.id === 'player') {
                        this.syncBattlePlayerActor(clone);
                        return null;
                    }
                    const cc = this.ai.creatures.find((v) => `ai:${v.id}` === clone.id);
                    if (!cc) return 'AI 演员不存在';
                    this.syncBattleActorFromCreature(clone, cc);
                    return null;
                };
                const usClone: BattleActor = { ...us, conditions: [...us.conditions] };
                const themClone: BattleActor = { ...them, conditions: [...them.conditions] };
                const usErr = syncClone(us, usClone);
                if (usErr) return { ok: false, reason: usErr };
                const themErr = syncClone(them, themClone);
                if (themErr) return { ok: false, reason: themErr };
                const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
                const effectivePair = effectiveBattle.pairs.find((p) => p.us === pair.us && p.them === pair.them)!;
                const pairClone = { ...effectivePair };
                const availabilityBattle: BattleState = {
                    ...effectiveBattle,
                    combatants: effectiveBattle.combatants.map((a) => a.id === usClone.id ? usClone :
                        a.id === themClone.id ? themClone : a),
                    pairs: effectiveBattle.pairs.map((p) => p === effectivePair ? pairClone : p),
                };
                if (!options.skipAvailabilityCheck) {
                    const availability = checkBattleMoveAvailability(availabilityBattle, pairClone, move);
                    if (availability.status !== 'available')
                        return { ok: false, reason: `退出行动不可用: ${availability.reason}`,
                            detail: { availability } };
                }
                return { ok: true, value: {
                    actorId, targetId: pair.them, creatureId: typeof actor === 'number' ? actor : null,
                    partial, move, pair, us, them, exit: null, messages: [], unsupported: [],
                } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const data = this.host.data;
                const move = value.move;
                const nowMs = this.host.gameNowMs?.() ?? 0;
                const allRolls: number[] = [];
                const draw = () => { const v = txRng(); allRolls.push(v); return v; };
                const syncActor = (id: string): void => {
                    const actor = battle.combatants.find((a) => a.id === id);
                    if (!actor) return;
                    if (id === 'player') this.syncBattlePlayerActor(actor);
                    else {
                        const cc = this.ai.creatures.find((v) => `ai:${v.id}` === id);
                        if (cc) this.syncBattleActorFromCreature(actor, cc);
                    }
                };
                syncActor(value.actorId);
                syncActor(value.targetId);
                this.syncBattlePairSight(battle);
                const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
                const outcome = evaluateBattleMoveSuccess({
                    move, pair: value.pair, us: value.us, them: value.them, battle, tileLight,
                    precip: this.weather?.bPrecip ?? false, rng: draw,
                });
                if (!outcome.supported) throw Error(outcome.reason);
                if (!outcome.success) throw Error('非致死退出主判定失败');
                const combatantsBefore = battle.combatants.map((a) => a.id);
                const usApplied: BattleExitConditionEffect[] = [];
                const themApplied: BattleExitConditionEffect[] = [];
                const applyPlayerVec = (vec: [number, number, number]): BattleExitConditionEffect => {
                    const raw = vec[0];
                    const id = Math.abs(raw);
                    if (raw > 0) {
                        if (id === 155) {
                            if (this.host.worldAddCondition) this.host.worldAddCondition(98, draw);
                            else this.rawAdd(98);
                            this.recomputeStats();
                            return { id, applied: true, effect: 'just-moved', added: [98], removed: [] };
                        }
                        if (this.host.worldAddCondition) this.host.worldAddCondition(id, draw);
                        else this.rawAdd(id);
                        this.recomputeStats();
                        return { id, applied: true, effect: 'add', added: [id], removed: [] };
                    }
                    const present = this.hasCondition(id);
                    if (present) {
                        if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(id, draw);
                        else this.rawRemove(id);
                        this.recomputeStats();
                    }
                    return { id, applied: true, effect: present ? 'remove' : 'remove-noop',
                        added: [], removed: present ? [id] : [] };
                };
                const applyAiVec = (c: MapCreature, vec: [number, number, number]): BattleExitConditionEffect => {
                    const raw = vec[0];
                    const id = Math.abs(raw);
                    const addOne = (cid: number): void => {
                        if (!c.conditions.includes(cid)) {
                            c.conditions.push(cid);
                            const def = data.conditions.get(cid);
                            if (def && def.duration > 0) c.conditionStartMs[cid] = nowMs;
                        }
                    };
                    if (raw > 0) {
                        if (id === 155) {
                            addOne(98);
                            return { id, applied: true, effect: 'just-moved', added: [98], removed: [] };
                        }
                        addOne(id);
                        return { id, applied: true, effect: 'add', added: [id], removed: [] };
                    }
                    const removed: number[] = [];
                    while (c.conditions.includes(id)) {
                        c.conditions.splice(c.conditions.indexOf(id), 1);
                        delete c.conditionStartMs[id];
                        removed.push(id);
                    }
                    return { id, applied: true, effect: removed.length ? 'remove' : 'remove-noop',
                        added: [], removed };
                };
                const actorCreature = value.actorId === 'player' ? null :
                    this.ai.creatures.find((v) => `ai:${v.id}` === value.actorId)!;
                const targetCreature = value.targetId === 'player' ? null :
                    this.ai.creatures.find((v) => `ai:${v.id}` === value.targetId)!;
                for (const vec of move.consequences.vUsConditions) {
                    usApplied.push(value.actorId === 'player' ? applyPlayerVec(vec) : applyAiVec(actorCreature!, vec));
                }
                for (const vec of move.consequences.vThemConditions) {
                    themApplied.push(value.targetId === 'player' ? applyPlayerVec(vec) : applyAiVec(targetCreature!, vec));
                }
                const hasCondition = (id: string, cid: number): boolean => id === 'player' ?
                    this.hasCondition(cid) : (this.ai.creatures.find((v) => `ai:${v.id}` === id)?.conditions.includes(cid) ?? false);
                if (value.partial) {
                    if (!hasCondition(value.actorId, 500) || !hasCondition(value.targetId, 500))
                        throw Error('退出双方未获得条件 500，非致死退出未触发');
                } else if (!battle.combatants.every((a) => hasCondition(a.id, 500)))
                    throw Error('条件 500 未覆盖所有活跃战斗者，非致死退出未触发');
                const postCombatIds = [...data.conditions.values()]
                    .filter((d) => d.removePostCombat).map((d) => d.id).sort((a, b) => a - b);
                const pairApplied: { id: number; effect: string; applied: boolean; detail?: unknown }[] = [];
                for (const vec of move.consequences.vPairConditions) {
                    const id = vec[0];
                    const detail = this.applyCombatFactionRepCondition(value.pair, id, battle, nowMs, draw);
                    pairApplied.push({ id, effect: 'faction-rep', applied: true, detail });
                }
                const exitActions: BattleExitAction[] = [];
                const exitIds = value.partial ? [value.actorId] : combatantsBefore;
                for (const id of exitIds) {
                    const removedPostCombat: number[] = [];
                    let removed506 = false;
                    if (id === 'player') {
                        if (this.host.worldAddCondition) this.host.worldAddCondition(376, draw);
                        else this.rawAdd(376);
                        for (const cid of postCombatIds) {
                            let guard = 0;
                            while (this.hasCondition(cid) && guard++ < 16) {
                                if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(cid, draw);
                                else this.rawRemove(cid);
                            }
                            if (guard > 0) removedPostCombat.push(cid);
                        }
                        this.recomputeStats();
                    } else {
                        const c = this.ai.creatures.find((v) => `ai:${v.id}` === id)!;
                        if (!c.conditions.includes(376)) {
                            c.conditions.push(376);
                            c.conditionStartMs[376] = nowMs;
                        }
                        for (const cid of postCombatIds) {
                            if (c.conditions.includes(cid)) {
                                while (c.conditions.includes(cid)) c.conditions.splice(c.conditions.indexOf(cid), 1);
                                delete c.conditionStartMs[cid];
                                removedPostCombat.push(cid);
                            }
                        }
                        if (c.conditions.includes(506)) {
                            while (c.conditions.includes(506)) c.conditions.splice(c.conditions.indexOf(506), 1);
                            delete c.conditionStartMs[506];
                            removed506 = true;
                        }
                    }
                    const actor = battle.combatants.find((a) => a.id === id);
                    if (actor) {
                        actor.exitBattle = 0;
                        actor.moveId = null;
                        actor.targetId = null;
                        actor.moveLastId = null;
                        actor.targetLastId = null;
                    }
                    exitActions.push({ actorId: id, exitBattleValue: 0, removed: true,
                        condition376Added: true, removedPostCombat, removed506, teleported: false });
                }
                let combatantsAfter: string[] = [];
                if (value.partial) {
                    const idx = battle.combatants.findIndex((a) => a.id === value.actorId);
                    if (idx < 0) throw Error('退出行动者不在 Battle 战斗者列表');
                    battle.combatants.splice(idx, 1);
                    const keptPairs = battle.pairs.filter((p) => p.us !== value.actorId && p.them !== value.actorId);
                    battle.pairs.splice(0, battle.pairs.length, ...keptPairs);
                    combatantsAfter = battle.combatants.map((a) => a.id);
                } else {
                    battle.combatants.splice(0, battle.combatants.length);
                    battle.pairs.splice(0, battle.pairs.length);
                    this.battle = null;
                    if (this.blocked && this.blocked.kind === 'combat') this.blocked = null;
                    this.battleEntry = null;
                }
                if (this.battle) this.syncBattlePairSight(this.battle);
                const aiNow = targetCreature ?? actorCreature;
                const exit: BattleLastExit = {
                    actorId: value.actorId, targetId: value.targetId, moveId,
                    success: outcome.success, branch: outcome.branch,
                    chanceType: [...outcome.chanceType] as [number, number, number],
                    chance: outcome.chance, checkRolls: [...outcome.rolls], rolls: allRolls,
                    draws: allRolls.length,
                    usConditionsApplied: usApplied, themConditionsApplied: themApplied,
                    pairConditionsDeferred: [],
                    pairConditionsApplied: pairApplied,
                    exitTriggered: true,
                    exitReason: value.partial ? 'actor-condition-500-partial' : 'all-condition-500',
                    combatantsBefore, combatantsAfter, exitActions, battleClosed: !value.partial,
                    conditionsAfter: {
                        player: [...this.host.conditions].filter(([, n]) => n > 0).map(([cid]) => cid),
                        ai: aiNow ? [...aiNow.conditions] : [],
                    },
                    messages: [], unsupported: [],
                };
                exit.messages = this.messages.slice(messagesBefore).map((m) => ({ text: m.text, color: m.color }));
                value.exit = exit;
                this.battleLastExit = exit;
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!value.exit) return '未记录非致死退出结果';
                const exit = value.exit;
                if (this.battleLastExit !== exit) return 'battleLastExit 未写入';
                if (this.host.alive === false) return '玩家在非致死退出中死亡';
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0) return `玩家出现致命状态(${playerFatal.join(',')})`;
                const aiAfter = JSON.stringify(this.ai.creatures.map((c) => ({ id: c.id, col: c.col, row: c.row,
                    wounds: c.wounds, vitals: c.vitals })));
                if (aiAfter !== aiBefore) return '非致死退出修改了 AI 位置/伤口/生命体征';
                if (JSON.stringify(this.host.inv.snapshot()) !== inventoryBefore) return '非致死退出修改了玩家背包';
                if (JSON.stringify(this.host.wounds.snapshot()) !== woundsBefore) return '非致死退出修改了玩家伤口';
                const expectedPlayer = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                if (JSON.stringify(exit.conditionsAfter.player) !== JSON.stringify(expectedPlayer))
                    return '退出后玩家条件记录不一致';
                if (exit.battleClosed) {
                    if (this.battle !== null) return '非致死退出后战场未关闭';
                    if (this.blocked && this.blocked.kind === 'combat') return '非致死退出后战斗阻断未清除';
                    if (this.battleEntry !== null) return '非致死退出后 battleEntry 未清除';
                    if (!this.hasCondition(376)) return '玩家未获得退出战斗条件 376';
                    if (!this.hasCondition(500)) return '玩家缺少退出战斗条件 500';
                    for (const actorId of exit.combatantsBefore) {
                        if (actorId === 'player') continue;
                        const c = this.ai.creatures.find((v) => `ai:${v.id}` === actorId);
                        if (!c) return `退出后 AI ${actorId} 不存在`;
                        const fatal = c.conditions.filter((id) => this.host.data.conditions.get(id)?.fatal);
                        if (fatal.length > 0) return `AI 出现致命状态(${fatal.join(',')})`;
                        if (!(c.vitals.blood > 0)) return 'AI 生命体征归零，死亡结算尚未启用';
                        if (!c.conditions.includes(376)) return `AI ${c.id} 未获得退出战斗条件 376`;
                        if (!c.conditions.includes(500)) return `AI ${c.id} 缺少退出战斗条件 500`;
                        if (c.conditions.includes(506)) return `AI ${c.id} 未移除 506`;
                    }
                    if (exit.exitActions.length !== 2 || exit.exitActions.some((a) => !a.removed))
                        return '退出动作未覆盖全部战斗者';
                    if (exit.combatantsAfter.length !== 0) return '退出后仍有战斗者';
                } else {
                    if (this.battle === null) return '多 AI 部分退出后仍有存活战斗者，战场不得关闭';
                    if (this.battleEntry === null) return '多 AI 部分退出后 battleEntry 未保留';
                    if (exit.exitActions.length !== 1 || exit.exitActions[0].actorId !== exit.actorId ||
                        !exit.exitActions[0].removed)
                        return '多 AI 部分退出动作未精确覆盖退出 AI';
                    const battleIds = this.battle.combatants.map((a) => a.id);
                    if (JSON.stringify(battleIds) !== JSON.stringify(exit.combatantsAfter))
                        return '多 AI 部分退出后剩余战斗者与记录不一致';
                    if (this.battle.pairs.length !== battleIds.length * (battleIds.length - 1))
                        return '多 AI 部分退出后剩余 CombatPair 数量不一致';
                    if (this.battle.pairs.some((p) => p.us === exit.actorId || p.them === exit.actorId))
                        return '多 AI 部分退出后仍保留退出 AI 的 CombatPair';
                    if (!this.hasCondition(500)) return '多 AI 部分退出玩家缺少退出条件 500';
                    if (!playerHad376Before && this.hasCondition(376))
                        return '多 AI 部分退出不得提前给玩家添加条件 376';
                    const exitingAi = this.ai.creatures.find((c) => `ai:${c.id}` === exit.actorId);
                    if (!exitingAi) return '多 AI 部分退出后退出 AI 不存在';
                    if (!exitingAi.conditions.includes(376)) return '退出 AI 未获得条件 376';
                    if (!exitingAi.conditions.includes(500)) return '退出 AI 缺少退出条件 500';
                    if (exitingAi.conditions.includes(506)) return '退出 AI 未移除 506';
                    const beforeConds = JSON.parse(aiConditionsBefore) as { id: number; conditions: number[] }[];
                    for (const c of this.ai.creatures) {
                        if (`ai:${c.id}` === exit.actorId) continue;
                        const before = beforeConds.find((v) => v.id === c.id);
                        if (before && JSON.stringify(before.conditions) !== JSON.stringify(c.conditions))
                            return `多 AI 部分退出修改了未退出 AI ${c.id} 的条件`;
                        if (c.conditions.includes(376) && !(before?.conditions.includes(376)))
                            return `多 AI 部分退出给未退出 AI ${c.id} 添加了条件 376`;
                    }
                    const actorAi = this.ai.creatures.find((c) => `ai:${c.id}` === exit.actorId);
                    const targetAi = exit.targetId === 'player' ? null :
                        this.ai.creatures.find((c) => `ai:${c.id}` === exit.targetId);
                    const recordedAi = exit.conditionsAfter.ai;
                    const matches = (recordedAi.length === 0 && !targetAi) ||
                        (actorAi && JSON.stringify(recordedAi) === JSON.stringify(actorAi.conditions)) ||
                        (targetAi && JSON.stringify(recordedAi) === JSON.stringify(targetAi.conditions));
                    if (!matches) return '多 AI 部分退出 AI 条件记录不一致';
                }
                for (const action of exit.exitActions) {
                    if (action.actorId === 'player') {
                        for (const cid of action.removedPostCombat) {
                            if (this.hasCondition(cid)) return `玩家退出后仍保留战后移除条件 ${cid}`;
                        }
                    } else {
                        const c = this.ai.creatures.find((v) => `ai:${v.id}` === action.actorId);
                        if (!c) return '退出后 AI 不存在';
                        for (const cid of action.removedPostCombat) {
                            if (c.conditions.includes(cid)) return `AI 退出后仍保留战后移除条件 ${cid}`;
                        }
                    }
                }
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
            },
            detail: (value) => ({
                exit: value?.exit ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
                unsupported: value?.unsupported ?? [],
            }),
            commitReason: '提交非致死停战/交谈退出：应用双方条件 500/499/155→98/-137、配对 496 声望、ExitBattle=0 清理、条件 376 与战后条件移除、关闭战场并清除战斗阻断；无死亡/掉落/传送',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        return { record: result.record, exit: result.value?.exit ?? null };
    }

    private aiDeathPreflight(targetCreatureId?: number): { ok: true; value: AIDeathPreflightData } |
        { ok: false; reason: string; detail?: Record<string, unknown> } {
        const battle = this.battle;
        if (!battle) return { ok: false, reason: '战场尚未创建，不能结算 AI 死亡' };
        if (battle.combatants.length < 2 || battle.combatants.length > 3 ||
            battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1))
            return { ok: false, reason: '阶段二十六仅支持单一 AI 与单一玩家，阶段二十八最多支持两个 AI 与单一玩家' };
        const player = battle.combatants.find((a) => a.id === 'player');
        const aiActors = battle.combatants.filter((a) => a.id.startsWith('ai:'));
        if (!player || aiActors.length < 1 || aiActors.length > 2 || aiActors.some((a) => a.creatureId == null))
            return { ok: false, reason: 'AI 死亡结算的战斗者配对未解析' };
        if (this.host.alive === false)
            return { ok: false, reason: '玩家已死亡，阶段二十六仅支持玩家存活时的 AI 死亡' };
        const battleCreatureIds = new Set(aiActors.map((a) => a.creatureId!));
        if (this.ai.creatures.length !== aiActors.length ||
            this.ai.creatures.some((v) => !battleCreatureIds.has(v.id)))
            return { ok: false, reason: aiActors.length === 1
                ? '地图存在其他 AI，阶段二十六仅支持单一 AI 死亡'
                : '地图 AI 与战场战斗者不一致，阶段二十八不能结算多 AI 死亡' };
        if (this.ai.creatures.some((v) => v.col !== this.currentHex.col || v.row !== this.currentHex.row))
            return { ok: false, reason: '存在不在当前地块的 AI，阶段二十八不能结算 AI 死亡' };
        const preData = this.host.data;
        const eligible = aiActors.filter((a) => {
            const cc = this.ai.creatures.find((v) => v.id === a.creatureId)!;
            const fatal = cc.conditions.filter((id) => preData.conditions.get(id)?.fatal);
            return fatal.length > 0 || !(cc.vitals.blood > 0);
        });
        let ai: BattleActor;
        if (targetCreatureId != null) {
            const found = aiActors.find((a) => a.creatureId === targetCreatureId);
            if (!found) return { ok: false, reason: '指定的 AI 死亡目标不在战场战斗者中' };
            ai = found;
        } else if (eligible.length === 1) {
            ai = eligible[0];
        } else if (eligible.length === 0) {
            return { ok: false, reason: 'AI 尚未处于死亡状态（无致命条件且生命体征未归零），阶段二十六不推断死亡' };
        } else {
            return { ok: false, reason: 'AI 死亡目标不唯一：多个 AI 同时满足死亡条件，需指定 creatureId' };
        }
        const c = this.ai.creatures.find((v) => `ai:${v.id}` === ai.id);
        if (!c || c.id !== ai.creatureId) return { ok: false, reason: '目标不是真实同格 AI 生物' };
        if (this.currentHex.col !== battle.tile.x || this.currentHex.row !== battle.tile.y)
            return { ok: false, reason: '战场地块与当前地块不一致' };
        const data = this.host.data;
        const playerConditions = [...this.host.conditions].filter(([, n]) => n > 0)
            .map(([id]) => id).sort((a, b) => a - b);
        const unknownPlayer = playerConditions.find((id) => !data.conditions.has(id));
        if (unknownPlayer != null)
            return { ok: false, reason: `玩家存在未定义条件 ${unknownPlayer}，不能结算 AI 死亡` };
        const playerFatal = playerConditions.filter((id) => data.conditions.get(id)?.fatal);
        if (playerFatal.length > 0)
            return { ok: false, reason: `玩家处于致命状态(${playerFatal.join(',')})，不能结算 AI 死亡` };
        if (!(this.host.vitals.blood > 0))
            return { ok: false, reason: '玩家生命体征归零，不能结算 AI 死亡' };
        const unknownAi = c.conditions.find((id) => !data.conditions.has(id));
        if (unknownAi != null)
            return { ok: false, reason: `AI 存在未定义条件 ${unknownAi}，不能结算 AI 死亡` };
        const fatalConditions = c.conditions.filter((id) => data.conditions.get(id)?.fatal)
            .sort((a, b) => a - b);
        const blood = c.vitals.blood;
        if (fatalConditions.length === 0 && blood > 0)
            return { ok: false, reason: 'AI 尚未处于死亡状态（无致命条件且生命体征未归零），阶段二十六不推断死亡' };
        const template = data.creatures.templates.get(c.templateId);
        if (!template) return { ok: false, reason: `AI 模板 ${c.templateId} 未解析` };
        const corpseId = template.corpseId;
        const table = Number.isFinite(corpseId) && corpseId > 0 ? data.treasures.get(String(corpseId)) : undefined;
        if (!table)
            return { ok: false, reason: `AI 模板 ${c.templateId} 的尸体 treasure 表 ${corpseId} 不存在` };
        if (!c.equipment || c.equipmentUnresolved || c.startingTreasureUnresolved)
            return { ok: false, reason: 'AI 装备/初始 treasure 尚未实例化，不能结算死亡掉落' };
        if (c.equipment.issues.length > 0)
            return { ok: false, reason: `AI 装备存在未解决问题: ${c.equipment.issues[0].code}` };
        const invErrors = validateAIInventoryPlain(c.equipment.inventory, data);
        if (invErrors.length > 0)
            return { ok: false, reason: `AI 装备库存结构不支持: ${invErrors[0]}` };
        const plain = c.equipment.inventory;
        const source = new Map(plain.items.map((s) => [s.uid, s]));
        const slotMap = new Map(plain.slots.map(([slot, levels]) => [slot, levels]));
        const rootUids: number[] = [];
        const seen = new Set<number>();
        for (const slot of [...AI_INV_CATEGORY_ORDER, ...AI_WOUND_SLOT_ORDER]) {
            const levels = slotMap.get(slot) ?? [];
            for (const level of levels) {
                for (const uid of level) {
                    if (seen.has(uid)) continue;
                    seen.add(uid);
                    rootUids.push(uid);
                }
            }
        }
        for (const uid of rootUids) {
            const s = source.get(uid);
            if (!s) return { ok: false, reason: `AI 装备槽位引用的物品 uid ${uid} 不存在` };
            if (s.parentUid != null || s.componentOf != null)
                return { ok: false, reason: `AI 槽位物品 uid ${uid} 不是顶层物品` };
            const def = data.items.get(s.defId);
            if (!def) return { ok: false, reason: `AI 物品 ${s.defId}(uid=${uid}) 定义缺失` };
            if (def.group === 12 || s.defId === '93.4' || s.defId === '93.5')
                return { ok: false, reason: `AI 携带未支持容器 ${s.defId}(uid=${uid})` };
        }
        if (this.pendingWorldEncounter)
            return { ok: false, reason: '存在待处理遭遇队列，阶段二十六不能结算 AI 死亡' };
        const pendingBad = this.pendingEncounters.find((id) => id !== 236);
        if (pendingBad != null)
            return { ok: false, reason: `存在未实现遭遇 ${pendingBad}，阶段二十六不能结算 AI 死亡` };
        const queueBad = this.combatEncounterQueue.find((id) => id !== 236);
        if (queueBad != null)
            return { ok: false, reason: `战斗遭遇队列包含未实现遭遇 ${queueBad}，阶段二十六不能结算 AI 死亡` };
        const campUids = [...(this.host.inv.tileCamps.get(this.currentHex.index) ?? [])];
        for (const campUid of campUids) {
            if (!this.host.inv.items.has(campUid))
                return { ok: false, reason: `营地容器 uid ${campUid} 不存在` };
        }
        const campContentsBefore = campUids.reduce((n, uid) =>
            n + (this.host.inv.items.get(uid)?.contents.length ?? 0), 0);
        return { ok: true, value: {
            creatureId: c.id, templateId: c.templateId,
            name: template.namePublic || template.namePrivate || `生物#${c.id}`,
            corpseId, corpseGroups: table.groups.length,
            corpseEntries: table.groups.reduce((n, group) => n + group.length, 0),
            fatalConditions, blood, conditionsBefore: [...c.conditions],
            aiRootUids: rootUids,
            battleBefore: { combatants: battle.combatants.map((a) => a.id),
                pairCount: battle.pairs.length, roundsResolved: battle.roundsResolved },
            campContentsBefore, playerConditionsBefore: playerConditions,
        } };
    }

    private applyAIDeathSettlement(value: AIDeathPreflightData,
        draw: () => number, fault?: string): BattleAIDeathSettlement {
        const data = this.host.data;
        const inv = this.host.inv;
        const battle = this.battle!;
        const c = this.ai.creatures.find((v) => v.id === value.creatureId)!;
        const steps: BattleAIDeathStep[] = [];
        steps.push({
            step: 'death-state', as3: 'src/Creature.as:761,2279; src/AICreature.as:1498', ok: true,
            detail: '设置死亡状态 m_bAlive=false/m_bKillQueue=false/visible=false；战斗中 Alive setter 立即调用 KillCreature（不走 m_bKillQueue）；AI 不置 m_bCondQueue，死亡期间无待处理条件队列。',
            state: { creatureId: c.id, templateId: c.templateId, fatalConditions: value.fatalConditions,
                blood: value.blood, conditionsBefore: value.conditionsBefore,
                conditionQueueModeled: true, killQueueModeled: true, killQueueDeferred: false,
                despawnQueue: false },
        });
        const battleBefore = { combatants: battle.combatants.map((a) => a.id),
            pairCount: battle.pairs.length, roundsResolved: battle.roundsResolved };
        const aiActorId = `ai:${c.id}`;
        const aiIndex = battle.combatants.findIndex((a) => a.id === aiActorId);
        if (aiIndex < 0) throw Error('AI 不在 Battle 战斗者列表');
        battle.combatants.splice(aiIndex, 1);
        const keptPairs = battle.pairs.filter((p) => p.us !== aiActorId && p.them !== aiActorId);
        battle.pairs.splice(0, battle.pairs.length, ...keptPairs);
        const creatureIndex = this.ai.creatures.findIndex((v) => v.id === c.id);
        if (creatureIndex < 0) throw Error('AI 不在 CreatureWorld 列表');
        this.ai.creatures.splice(creatureIndex, 1);
        steps.push({
            step: 'remove-ai', as3: 'src/Battle.as:77; src/Creature.as:761', ok: true,
            detail: '从 Battle.RemoveCreature 移除并清理双向 CombatPair，再从 CreatureWorld 当前地块移除。',
            state: { battleCombatants: battle.combatants.map((a) => a.id),
                pairCount: battle.pairs.length, creatureCount: this.ai.creatures.length },
        });
        const rolls: number[] = [];
        const lootTrace: LootRollTrace[] = [];
        const roll = () => { const v = draw(); rolls.push(v); return v; };
        const unsupported: string[] = [];
        const unplacedBefore = inv.unplaced.length;
        const loot = generateTreasureLoot(data, inv, value.corpseId, {
            roll, inPlayState: true, onUnsupported: (message) => unsupported.push(message),
            onRoll: (entry) => lootTrace.push(entry),
        });
        if (unsupported.length > 0)
            throw Error(`尸体 treasure 生成包含未支持分支: ${unsupported.join('; ')}`);
        if (inv.unplaced.length > unplacedBefore)
            throw Error('尸体 treasure 生成产生未放置物品，无法完整掉落');
        const generatedUids = [...loot.allTopUids];
        const generated = generatedUids.map((uid) => {
            const item = inv.items.get(uid);
            if (!item) throw Error(`尸体 treasure 物品 uid ${uid} 丢失`);
            return { uid, defId: item.defId, contents: item.contents.length };
        });
        steps.push({
            step: 'generate-treasure', as3: 'src/AICreature.as:1502-1503; src/TreasureGroup.as:28', ok: true,
            detail: 'DataHandler.GetTreasure(nCorpseID).GenerateTreasure() 生成尸体战利品，并准备 AI GetItems(true,true,false,true) 携带物。',
            state: { corpseId: value.corpseId, generatedUids: generated.map((g) => g.uid), rolls: rolls.length },
        });
        const adopt = inv.adoptPlainItems(c.equipment!.inventory, (id) => data.items.get(id), value.aiRootUids);
        if (!adopt.ok) throw Error(`AI 携带物品导入失败: ${adopt.reason}`);
        if (fault === 'drop-fail') throw Error('AI 死亡掉落失败（故障注入）');
        const aiItems = adopt.adopted.map((uid) => {
            const item = inv.items.get(uid)!;
            return { uid, defId: item.defId, contents: item.contents.length, componentOf: item.componentOf };
        });
        const groundKey = `${this.currentHex.col},${this.currentHex.row}`;
        const existingGround = inv.groundContainer(groundKey, false);
        const groundBefore = existingGround?.contents.length ?? 0;
        const ground = inv.groundContainer(groundKey, true);
        if (!ground) throw Error('当前地块无法创建地面容器 93.4');
        const campUids = [...(inv.tileCamps.get(this.currentHex.index) ?? [])];
        const campBefore = campUids.reduce((n, uid) =>
            n + (inv.items.get(uid)?.contents.length ?? 0), 0);
        const drops: BattleAIDeathDrop[] = [];
        const queue: { uid: number; source: 'corpse-treasure' | 'ai-item' }[] = [
            ...generatedUids.map((uid) => ({ uid, source: 'corpse-treasure' as const })),
            ...value.aiRootUids.map((uid) => ({ uid, source: 'ai-item' as const })),
        ];
        for (const entry of queue) {
            const item = inv.items.get(entry.uid);
            if (!item) throw Error(`掉落物品 uid ${entry.uid} 不存在`);
            let placed: { containerUid: number; containerDefId: string; placedIn: 'ground' | 'camp';
                x: number; y: number } | null = null;
            const tryPlace = (containerUid: number, placedIn: 'ground' | 'camp'): boolean => {
                const result = inv.moveToContainer(entry.uid, containerUid, { auto: true });
                if (!result.ok) return false;
                const moved = inv.items.get(entry.uid)!;
                placed = { containerUid, containerDefId: inv.items.get(containerUid)?.defId ?? '',
                    placedIn, x: moved.offsetX, y: moved.offsetY };
                return true;
            };
            if (!tryPlace(ground.uid, 'ground')) {
                for (const campUid of campUids) {
                    if (!inv.items.has(campUid)) continue;
                    if (tryPlace(campUid, 'camp')) break;
                }
            }
            const finalPlaced = placed as { containerUid: number; containerDefId: string;
                placedIn: 'ground' | 'camp'; x: number; y: number } | null;
            if (!finalPlaced) throw Error(`AI 死亡掉落失败：地面与营地空间不足，无法放置 ${item.def.name}(${item.defId}, uid=${entry.uid})`);
            drops.push({ uid: entry.uid, defId: item.defId, source: entry.source, ...finalPlaced });
        }
        const groundAfter = ground.contents.length;
        const campAfter = campUids.reduce((n, uid) =>
            n + (inv.items.get(uid)?.contents.length ?? 0), 0);
        steps.push({
            step: 'drop-items', as3: 'src/Creature.as:1937; src/AICreature.as:1505; src/GUIInventory.as:2031', ok: true,
            detail: '按 GenerateTreasure.concat(GetItems) 顺序逐个 DropItem：先地面 GroundObject，再依次尝试每个 m_vCampItems。',
            state: { dropCount: drops.length, groundBefore, groundAfter, campBefore, campAfter },
        });
        steps.push({
            step: 'capacity', as3: 'src/GUIInventory.as:2031; src/AICreature.as:1505', ok: true,
            detail: 'ground/camp 容量全部满足；任一物品无法放入时事务抛出并完整回滚，不保留半组掉落。',
            state: { campCount: campUids.length, campItemsMax: this.currentHex.type.campItems ?? 0,
                groundContainerUid: ground.uid },
        });
        const conditionsAfterDrops = [...this.host.conditions].filter(([, n]) => n > 0)
            .map(([id]) => id).sort((a, b) => a - b);
        const postCombatIds = [...data.conditions.values()]
            .filter((d) => d.removePostCombat).map((d) => d.id).sort((a, b) => a - b);
        const remainingCombatants = battle.combatants.map((a) => a.id);
        const keepBattle = remainingCombatants.length > 1;
        const playerActor = battle.combatants.find((a) => a.id === 'player') ?? null;
        const removedPostCombat: number[] = [];
        let condition376Added = false;
        if (!keepBattle) {
            if (!this.hasCondition(376)) {
                if (this.host.worldAddCondition) this.host.worldAddCondition(376, draw);
                else this.rawAdd(376);
                condition376Added = true;
            }
            for (const cid of postCombatIds) {
                let guard = 0;
                while (this.hasCondition(cid) && guard++ < 16) {
                    if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(cid, draw);
                    else this.rawRemove(cid);
                    removedPostCombat.push(cid);
                }
            }
            this.recomputeStats();
            if (playerActor) {
                playerActor.exitBattle = 0;
                playerActor.moveId = null;
                playerActor.targetId = null;
                playerActor.moveLastId = null;
                playerActor.targetLastId = null;
            }
            battle.combatants.splice(0);
            battle.pairs.splice(0);
            this.battle = null;
            if (this.blocked && this.blocked.kind === 'combat') this.blocked = null;
            this.battleEntry = null;
        }
        const playerConditionsAfter = [...this.host.conditions].filter(([, n]) => n > 0)
            .map(([id]) => id).sort((a, b) => a - b);
        steps.push({
            step: 'cleanup-battle', as3: 'src/Battle.as:200,322; src/Creature.as:1628', ok: true,
            detail: keepBattle
                ? 'ProcessRemoveQueue 移除死亡 AI 与其双向 CombatPair；仍有存活 AI，战场保持开启，不添加玩家 376/不清理战后条件/不关闭战斗阻断。'
                : 'ProcessRemoveQueue/CloseBattle：剩余玩家 ExitBattle=0、添加 376、移除 bRemovePostCombat 条件，清空战场与战斗阻断。',
            state: { playerConditions: playerConditionsAfter, removedPostCombat, battleClosed: !keepBattle,
                remainingCombatants, remainingPairs: battle.pairs.length },
        });
        const settlement: BattleAIDeathSettlement = {
            creatureId: c.id, templateId: c.templateId, name: value.name, corpseId: value.corpseId,
            deathState: { alive: false, removedFromBattle: true, removedFromMap: true,
                fatalConditions: value.fatalConditions, blood: value.blood,
                conditionsBefore: value.conditionsBefore },
            steps, battleBefore, battleAfter: keepBattle
                ? { closed: false, combatants: remainingCombatants, pairCount: battle.pairs.length }
                : { closed: true, combatants: [], pairCount: 0 },
            corpseTreasure: { tableId: value.corpseId, groups: value.corpseGroups,
                entries: value.corpseEntries, generatedUids, generated, trace: lootTrace },
            aiItems: { rootUids: [...value.aiRootUids], items: aiItems },
            drops,
            capacity: { groundContainerUid: ground.uid, groundBefore, groundAfter,
                campCount: campUids.length, campItemsMax: this.currentHex.type.campItems ?? 0,
                campBefore, campAfter, campContentsBefore: value.campContentsBefore, campContentsAfter: campAfter },
            postCombat: { conditionsAfterDrops, condition376Added, removedPostCombat,
                removed506: false, playerConditionsAfter,
                conditionQueueModeled: true, killQueueModeled: true, despawnQueue: false },
            messages: [{ text: `${value.name} 死亡。`, color: COLORS.bad }],
            rolls: [...rolls], draws: rolls.length, rngCursor: rolls.length,
        };
        steps.push({
            step: 'update-world', as3: 'src/AICreature.as:1498; src/Creature.as:761; src/PlayState.as:1366', ok: true,
            detail: keepBattle
                ? '世界状态更新：死亡 AI 已从 CreatureWorld/Battle 移除，掉落进入地面/营地；玩家与剩余 AI 继续战斗。'
                : '世界状态更新：AI 已从 CreatureWorld/Battle 移除，掉落进入地面/营地，玩家存活且战斗关闭。',
            state: { creatureCount: this.ai.creatures.length, battlePresent: this.battle !== null,
                dropCount: drops.length, playerAlive: this.host.alive !== false, battleClosed: !keepBattle },
        });
        this.battleLastAIDeath = settlement;
        return settlement;
    }

    runCombatTransactionAIDeath(rolls: number[] = [],
        options: { fault?: 'apply-throw' | 'validate-fail' | 'drop-fail'; suppressRecord?: boolean; creatureId?: number } = {}): {
            record: CombatTransactionRecord; settlement: BattleAIDeathSettlement | null; rngCursor: number;
        } {
        type AIDeathValue = { pre: AIDeathPreflightData | null; settlement: BattleAIDeathSettlement | null };
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const coreBefore = this.combatCoreFingerprint();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        const txLogBefore = this.combatTransactions.length;
        const dateBefore = JSON.stringify(this.host.date);
        const turnsBefore = this.turns;
        const movesLeftBefore = this.movesLeft;
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const playerVitalsBefore = JSON.stringify({ blood: this.host.vitals.blood,
            immune: this.host.vitals.immune, pain: this.host.vitals.pain,
            coreTemp: this.host.vitals.coreTemp });
        let settlementForDetail: BattleAIDeathSettlement | null = null;
        const result = runCombatTransaction<AIDeathValue>({
            kind: 'battle-ai-death', action: 'ai-death', rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const pre = this.aiDeathPreflight(options.creatureId);
                if (!pre.ok) return pre;
                return { ok: true, value: { pre: pre.value, settlement: null } };
            },
            apply: (value, txRng) => {
                if (!value.pre) throw Error('AI 死亡预检数据缺失');
                const settlement = this.applyAIDeathSettlement(value.pre, txRng, options.fault);
                value.settlement = settlement;
                settlementForDetail = settlement;
                if (options.fault === 'apply-throw') throw Error('AI 死亡结算 apply 异常');
                if (!this.battle && this.host.alive !== false) {
                    const routeRoll = () => {
                        const v = txRng();
                        settlement.rolls.push(v);
                        settlement.draws = settlement.rolls.length;
                        settlement.rngCursor = settlement.rolls.length;
                        return v;
                    };
                    const outcome = this.encounterCheck(this.currentHex, false, true, routeRoll);
                    if (outcome.contactFailure)
                        throw Error(`AI 死亡后遭遇未结算: ${outcome.reason ?? '未知原因'}`);
                    const lastId = this.combatEncounterQueue[this.combatEncounterQueue.length - 1];
                    if (lastId === 236) this.combatEncounterQueue.pop();
                }
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return 'AI 死亡结算校验失败';
                const settlement = value.settlement;
                if (!settlement) return 'AI 死亡未生成结算结果';
                if (JSON.stringify(this.battleLastAIDeath) !== JSON.stringify(settlement))
                    return 'battleLastAIDeath 未写入';
                if (this.ai.creatures.some((c) => c.id === settlement.creatureId))
                    return 'AI 死亡后仍在地图 CreatureWorld';
                if (settlement.deathState.alive !== false || !settlement.deathState.removedFromBattle ||
                    !settlement.deathState.removedFromMap) return 'AI 死亡状态标记不完整';
                const stepIds = settlement.steps.map((step) => step.step).join(',');
                if (stepIds !== 'death-state,remove-ai,generate-treasure,drop-items,capacity,cleanup-battle,update-world')
                    return 'AI 死亡步骤顺序不符合 AS3';
                if (this.host.alive === false) return 'AI 死亡结算修改了玩家存活状态';
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore)
                    return 'AI 死亡结算修改了玩家伤口';
                if (JSON.stringify({ blood: this.host.vitals.blood, immune: this.host.vitals.immune,
                    pain: this.host.vitals.pain, coreTemp: this.host.vitals.coreTemp }) !== playerVitalsBefore)
                    return 'AI 死亡结算修改了玩家生命体征';
                if (JSON.stringify(this.host.date) !== dateBefore) return 'AI 死亡结算推进了日期';
                if (this.turns !== turnsBefore || this.movesLeft !== movesLeftBefore)
                    return 'AI 死亡结算推进了回合/AP';
                if (this.combatTransactions.length !== txLogBefore)
                    return 'AI 死亡结算产生重复事务记录';
                if (settlement.draws !== settlement.rolls.length ||
                    settlement.draws !== (rng.snapshot ? rng.snapshot() : 0))
                    return 'AI 死亡抽签游标不一致';
                if (settlement.corpseTreasure.generatedUids.length !==
                    settlement.corpseTreasure.generated.length)
                    return '尸体 treasure 生成记录不一致';
                if (settlement.corpseTreasure.trace.length > settlement.rolls.length ||
                    settlement.corpseTreasure.trace.some((entry, index) =>
                        entry.seq !== index || entry.raw !== settlement.rolls[index]))
                    return '尸体 treasure 抽签 trace 与事务 RNG 游标不一致';
                const dropByUid = new Map(settlement.drops.map((d) => [d.uid, d]));
                for (const uid of settlement.corpseTreasure.generatedUids)
                    if (!dropByUid.has(uid)) return `尸体 treasure uid ${uid} 未掉落`;
                for (const uid of settlement.aiItems.rootUids)
                    if (!dropByUid.has(uid)) return `AI 物品 uid ${uid} 未掉落`;
                for (const drop of settlement.drops) {
                    const item = this.host.inv.items.get(drop.uid);
                    if (!item) return `掉落物 uid ${drop.uid} 丢失`;
                    const container = this.host.inv.items.get(drop.containerUid);
                    if (!container || !container.contents.includes(drop.uid))
                        return `掉落物 uid ${drop.uid} 未进入容器 ${drop.containerUid}`;
                    if (drop.placedIn === 'ground' && drop.containerDefId !== '93.4')
                        return '地面掉落容器不是 93.4';
                    if (drop.placedIn === 'camp' && !container.camp)
                        return '营地掉落容器不是营地实例';
                }
                const actualConditions = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).sort((a, b) => a - b);
                if (settlement.battleAfter.closed) {
                    if (this.battle !== null) return 'AI 死亡后战场未关闭';
                    if (this.battleEntry !== null) return 'AI 死亡后 battleEntry 未清除';
                    if (settlement.battleAfter.combatants.length !== 0 || settlement.battleAfter.pairCount !== 0)
                        return '单 AI 死亡后 battleAfter 必须为空战场';
                    if (!this.hasCondition(376)) return 'AI 死亡后玩家缺少条件 376';
                    for (const cid of settlement.postCombat.removedPostCombat) {
                        if (this.hasCondition(cid)) return `AI 死亡后玩家仍保留战后移除条件 ${cid}`;
                    }
                    const expectedConditions = [...new Set([...settlement.postCombat.conditionsAfterDrops, 376])]
                        .filter((id) => !settlement.postCombat.removedPostCombat.includes(id))
                        .sort((a, b) => a - b);
                    if (JSON.stringify(actualConditions) !== JSON.stringify(expectedConditions))
                        return `AI 死亡后玩家条件与预期不一致: 实际 ${JSON.stringify(actualConditions)} 预期 ${JSON.stringify(expectedConditions)}`;
                } else {
                    if (this.battle === null) return '多 AI 死亡后仍有存活 AI，战场不得关闭';
                    if (this.battleEntry === null) return '多 AI 死亡后 battleEntry 未保留';
                    const ids = this.battle.combatants.map((a) => a.id);
                    if (JSON.stringify(ids) !== JSON.stringify(settlement.battleAfter.combatants))
                        return '多 AI 死亡后剩余战斗者与 battleAfter 不一致';
                    if (this.battle.pairs.length !== settlement.battleAfter.pairCount ||
                        this.battle.pairs.length !== ids.length * (ids.length - 1))
                        return '多 AI 死亡后剩余 CombatPair 数量不一致';
                    const deadId = `ai:${settlement.creatureId}`;
                    if (this.battle.pairs.some((p) => p.us === deadId || p.them === deadId))
                        return '多 AI 死亡后仍保留死亡 AI 的 CombatPair';
                    if (settlement.postCombat.condition376Added)
                        return '多 AI 死亡后不得提前给玩家添加条件 376';
                    if (settlement.postCombat.removedPostCombat.length > 0)
                        return '多 AI 死亡后不得提前清理玩家战后条件';
                    if (JSON.stringify(actualConditions) !== JSON.stringify(settlement.postCombat.conditionsAfterDrops))
                        return '多 AI 死亡后玩家条件发生变化';
                }
                if (JSON.stringify(actualConditions) !== JSON.stringify(settlement.postCombat.playerConditionsAfter))
                    return 'AI 死亡后玩家条件快照不一致';
                if (!settlement.postCombat.conditionQueueModeled || !settlement.postCombat.killQueueModeled)
                    return 'AI 死亡条件队列/kill 队列未建模';
                if (actualConditions.some((id) => this.host.data.conditions.get(id)?.fatal))
                    return 'AI 死亡结算后玩家出现致命条件';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: (value) => ({
                settlement: value?.settlement ?? null,
                battleClosed: this.battle === null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交阶段二十六/二十八 AI 死亡最小闭环：按 AS3 顺序设置死亡状态→从 Battle/CreatureWorld 移除→生成 nCorpseID 尸体 treasure→DropItem 放置地面/营地→容量检查→单 AI 关闭战场/多 AI 保持剩余战场→更新世界；任一步失败完整回滚',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        if (result.record.status === 'committed' && result.value?.settlement) {
            for (const msg of result.value.settlement.messages)
                this.emit(msg.text, msg.color ?? COLORS.default);
        }
        return {
            record: result.record,
            settlement: result.record.status === 'committed' ? result.value?.settlement ?? null : null,
            rngCursor: result.rngCursor,
        };
    }

    private captureMapState(): PortSaveMapState {
        return {
            name: this.mapName,
            width: this.grid.width,
            height: this.grid.height,
            codes: this.grid.tiles.map((t) => t.code),
        };
    }

    private restoreMapTerrain(map: PortSaveMapState): void {
        for (let i = 0; i < this.grid.tiles.length; i++) {
            const code = map.codes[i];
            const tile = this.grid.tiles[i];
            if (tile.code === code) continue;
            const type = this.host.data.hexTypes.get(code);
            if (!type) throw Error(`地图地形码 ${code} 未定义`);
            tile.code = code;
            tile.type = type;
        }
        for (const def of this.host.data.barterHexes) {
            const tile = this.grid.getTile(def.x, def.y);
            if (tile) tile.barterTile = def.buys ? 1 : 2;
        }
    }

    private validateWeatherRaw(raw: unknown, label: string): string | null {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `存档${label}状态非法`;
        const wx = raw as Record<string, unknown>;
        for (const key of ['fTemp', 'fPrecipChance', 'fOvercastChance']) {
            if (typeof wx[key] !== 'number' || !Number.isFinite(wx[key] as number))
                return `存档${label}字段 ${key} 非法`;
        }
        for (const key of ['bPrecip', 'bOvercast', 'skyDay', 'skyNight', 'skyCloud', 'skyRain', 'skySnow']) {
            if (typeof wx[key] !== 'boolean') return `存档${label}字段 ${key} 非法`;
        }
        for (const key of ['strWeather', 'popup']) {
            if (typeof wx[key] !== 'string') return `存档${label}字段 ${key} 非法`;
        }
        return null;
    }

    private validateMapState(mapRaw: unknown): string | null {
        if (!mapRaw || typeof mapRaw !== 'object') return '存档缺少地图身份/地形状态';
        const map = mapRaw as Partial<PortSaveMapState>;
        if (typeof map.name !== 'string' || map.name !== this.mapName)
            return `存档地图 ${String(map.name)} 与当前世界地图 ${this.mapName} 不兼容`;
        if (!Number.isInteger(map.width) || !Number.isInteger(map.height) ||
            map.width !== this.grid.width || map.height !== this.grid.height)
            return '存档地图尺寸与当前世界不一致';
        if (!Array.isArray(map.codes) || map.codes.length !== this.grid.totalTiles)
            return '存档地图地形码数量与地图不一致';
        for (let i = 0; i < map.codes.length; i++) {
            const code = map.codes[i];
            if (!Number.isInteger(code) || !this.host.data.hexTypes.has(code))
                return `存档地图第 ${i} 格地形码非法`;
        }
        return null;
    }

    private validateSnapshotRestoration(snapRaw: Record<string, unknown>): string | null {
        const total = this.grid.totalTiles;
        const current = snapRaw.currentHex as { x?: unknown; y?: unknown } | null | undefined;
        if (!current || !Number.isInteger(current.x) || !Number.isInteger(current.y) ||
            !this.grid.getTile(current.x as number, current.y as number))
            return '存档当前坐标非法';
        const weatherIssue = this.validateWeatherRaw(snapRaw.weather, '天气');
        if (weatherIssue) return weatherIssue;
        if (snapRaw.weatherLast !== null) {
            const lastIssue = this.validateWeatherRaw(snapRaw.weatherLast, '上一天气');
            if (lastIssue) return lastIssue;
        }
        for (const key of ['timeOfDay', 'sheetIndex', 'prevTimeOfDay'] as const) {
            const value = snapRaw[key];
            if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 5)
                return `存档 ${key} 时段非法`;
        }
        if (!Number.isFinite(snapRaw.playerLeader) || (snapRaw.playerLeader as number) < 0 ||
            (snapRaw.playerLeader as number) > 1)
            return '存档玩家领导力非法';
        if (!Array.isArray(snapRaw.visibleTiles)) return '存档缺少可见格列表';
        const visibleSeen = new Set<number>();
        for (const raw of snapRaw.visibleTiles as unknown[]) {
            const p = raw as { x?: unknown; y?: unknown } | null;
            if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y))
                return '存档可见格坐标非法';
            const tile = this.grid.getTile(p.x as number, p.y as number);
            if (!tile) return `存档可见格索引越界 (${String(p.x)},${String(p.y)})`;
            if (visibleSeen.has(tile.index)) return '存档可见格列表存在重复索引';
            visibleSeen.add(tile.index);
        }
        if (!Array.isArray(snapRaw.exploredTiles)) return '旧版或不完整存档缺少探索状态';
        const explored = new Map<number, { exploredState: number; visited: boolean }>();
        for (const raw of snapRaw.exploredTiles as unknown[]) {
            const e = raw as { index?: unknown; exploredState?: unknown; visited?: unknown } | null;
            if (!e || !Number.isInteger(e.index) || (e.index as number) < 0 || (e.index as number) >= total)
                return '存档探索格索引非法';
            if (explored.has(e.index as number)) return '存档探索格索引重复';
            if (!Number.isInteger(e.exploredState) || (e.exploredState as number) < 0 ||
                (e.exploredState as number) > 2) return '存档探索状态值非法';
            if (typeof e.visited !== 'boolean') return '存档已访问标记非法';
            explored.set(e.index as number, { exploredState: e.exploredState as number, visited: e.visited });
        }
        for (const index of visibleSeen) {
            if ((explored.get(index)?.exploredState ?? 2) !== 0)
                return `存档可见格 ${index} 的探索状态不是当前可见`;
        }
        const exploredVisible = new Set<number>();
        for (const [index, st] of explored) if (st.exploredState === 0) exploredVisible.add(index);
        for (const index of exploredVisible) {
            if (!visibleSeen.has(index))
                return `存档可见格列表遗漏探索状态为当前可见的格 ${index}（visibleTiles=${visibleSeen.size}, exploredState0=${exploredVisible.size}）`;
        }
        if (visibleSeen.size !== exploredVisible.size)
            return `存档可见格列表与探索状态不一致（visibleTiles=${visibleSeen.size}, exploredState0=${exploredVisible.size}）`;
        if (!snapRaw.inv || typeof snapRaw.inv !== 'object' || Array.isArray(snapRaw.inv))
            return '存档缺少库存状态 inv';
        const invIssue = this.validateInventoryRaw(snapRaw.inv as Record<string, unknown>);
        if (invIssue) return invIssue;
        if (snapRaw.scavTutorialSeen !== undefined && typeof snapRaw.scavTutorialSeen !== 'boolean')
            return '存档搜寻教程标记非法';
        if (!Array.isArray(snapRaw.tileScavenge)) return '旧版或不完整存档缺少搜刮状态';
        const items = (snapRaw.inv as { items?: unknown } | undefined)?.items;
        const itemUids = new Set<number>();
        if (Array.isArray(items)) {
            for (const entry of items) {
                if (Array.isArray(entry)) itemUids.add(Number(entry[0]));
            }
        }
        const scavKeys = new Set<string>();
        for (const raw of snapRaw.tileScavenge as unknown[]) {
            if (!Array.isArray(raw) || raw.length !== 2 || typeof raw[0] !== 'string')
                return '存档搜刮状态结构非法';
            const key = raw[0];
            if (scavKeys.has(key)) return '存档搜刮状态键重复';
            scavKeys.add(key);
            const match = /^(\d+),(\d+)$/.exec(key);
            if (!match || !this.grid.getTile(Number(match[1]), Number(match[2])))
                return `存档搜刮状态索引非法: ${key}`;
            const st = raw[1] as { bScavenged?: unknown; lastUpdateHour?: unknown; siteUids?: unknown } | null;
            if (!st || typeof st.bScavenged !== 'boolean') return `存档搜刮标记非法: ${key}`;
            if (st.lastUpdateHour !== null && !Number.isFinite(st.lastUpdateHour))
                return `存档搜刮刷新时间非法: ${key}`;
            if (!Array.isArray(st.siteUids)) return `存档搜刮站点 UID 列表非法: ${key}`;
            const seenUids = new Set<number>();
            for (const uid of st.siteUids as unknown[]) {
                if (!Number.isInteger(uid) || (uid as number) < 0)
                    return `存档搜刮站点 UID 非法: ${key}`;
                if (seenUids.has(uid as number)) return `存档搜刮站点 UID 重复: ${key}`;
                seenUids.add(uid as number);
                if (!itemUids.has(uid as number))
                    return `存档搜刮站点 UID ${String(uid)} 引用的物品不存在`;
            }
        }
        if (!Array.isArray(snapRaw.immunities) ||
            !snapRaw.immunities.every((id) => Number.isInteger(id) && id > 0))
            return '存档免疫状态列表非法';
        if (new Set(snapRaw.immunities).size !== snapRaw.immunities.length)
            return '存档免疫状态列表存在重复';
        if (!Array.isArray(snapRaw.visited) ||
            !snapRaw.visited.every((id) => Number.isInteger(id) && this.host.data.encounters.has(id)))
            return '存档事件访问历史非法';
        if (!Array.isArray(snapRaw.visits) ||
            !snapRaw.visits.every((v) => v && typeof v === 'object' && !Array.isArray(v)))
            return '存档事件访问日志非法';
        if (!Array.isArray(snapRaw.transitions) ||
            !snapRaw.transitions.every((v) => v && typeof v === 'object' && !Array.isArray(v)))
            return '存档事件转移日志非法';
        if (typeof snapRaw.leftFacility !== 'boolean')
            return '存档离院标记非法';
        const triggerIds = new Set(this.host.data.triggers.map((t) => t.id));
        if (!Array.isArray(snapRaw.remainingTriggers))
            return '存档剩余触发器列表非法';
        const remainingIds = new Set<number>();
        for (const raw of snapRaw.remainingTriggers as unknown[]) {
            const t = raw as { id?: unknown } | null;
            if (!t || typeof t !== 'object' || !Number.isInteger(t.id) || !triggerIds.has(t.id as number))
                return `存档剩余触发器 ID 非法: ${String((t as { id?: unknown } | null)?.id)}`;
            if (remainingIds.has(t.id as number))
                return `存档剩余触发器 ID 重复: ${String(t.id)}`;
            remainingIds.add(t.id as number);
        }
        if (!Array.isArray(snapRaw.consumedTriggers) ||
            !snapRaw.consumedTriggers.every((id) => Number.isInteger(id) && triggerIds.has(id)))
            return '存档已消费触发器列表非法';
        const consumedSet = new Set<number>();
        for (const id of snapRaw.consumedTriggers as number[]) {
            if (consumedSet.has(id)) return `存档已消费触发器 ID 重复: ${id}`;
            consumedSet.add(id);
            if (remainingIds.has(id))
                return `存档触发器 ${id} 同时出现在剩余与已消费列表`;
        }
        if (!Array.isArray(snapRaw.randTriggerAreas))
            return '存档随机触发器区域列表非法';
        const areaIds = new Set<number>();
        for (const raw of snapRaw.randTriggerAreas as unknown[]) {
            const a = raw as { id?: unknown; name?: unknown; x?: unknown; y?: unknown } | null;
            if (!a || typeof a !== 'object' || !Number.isInteger(a.id) || !triggerIds.has(a.id as number) ||
                typeof a.name !== 'string' || !Number.isInteger(a.x) || !Number.isInteger(a.y) ||
                !this.grid.getTile(a.x as number, a.y as number))
                return '存档随机触发器区域条目非法';
            if (areaIds.has(a.id as number)) return `存档随机触发器区域 ID 重复: ${String(a.id)}`;
            areaIds.add(a.id as number);
        }
        if (!Array.isArray(snapRaw.pendingEncounters) ||
            !snapRaw.pendingEncounters.every((id) => Number.isInteger(id)))
            return '存档待处理遭遇列表非法';
        if (!Array.isArray(snapRaw.combatEncounterQueue) ||
            !snapRaw.combatEncounterQueue.every((id) => Number.isInteger(id)))
            return '存档战斗遭遇队列非法';
        if (!Array.isArray(snapRaw.battleRoundLog))
            return '存档战斗日志非法';
        const aiRaw = snapRaw.ai as {
            creatures?: unknown; forbidden?: unknown; nextId?: unknown;
        } | null;
        if (!aiRaw || typeof aiRaw !== 'object' || !Array.isArray(aiRaw.creatures) ||
            !Array.isArray(aiRaw.forbidden) || !Number.isInteger(aiRaw.nextId))
            return '存档 AI 状态结构非法';
        const creatureIds = new Set<number>();
        for (const raw of aiRaw.creatures as unknown[]) {
            const c = raw as Record<string, unknown> | null;
            if (!c || typeof c !== 'object' || !Number.isInteger(c.id) || (c.id as number) < 1)
                return '存档 AI 生物 UID 非法';
            if (creatureIds.has(c.id as number)) return `存档 AI 生物 UID 重复: ${String(c.id)}`;
            creatureIds.add(c.id as number);
            if (!Number.isInteger(c.templateId) ||
                !this.host.data.creatures.templates.has(c.templateId as number))
                return `存档 AI 生物 ${String(c.id)} 模板非法`;
            if (!Number.isInteger(c.col) || !Number.isInteger(c.row) ||
                !this.grid.getTile(c.col as number, c.row as number))
                return `存档 AI 生物 ${String(c.id)} 坐标非法`;
            if (!Array.isArray(c.conditions) ||
                !c.conditions.every((id) => Number.isInteger(id) && id > 0))
                return `存档 AI 生物 ${String(c.id)} 条件列表非法`;
            if (c.immunities != null && (!Array.isArray(c.immunities) ||
                !c.immunities.every((id) => Number.isInteger(id) && id > 0) ||
                new Set(c.immunities).size !== c.immunities.length))
                return `存档 AI 生物 ${String(c.id)} 免疫列表非法`;
            if (c.spied != null && typeof c.spied !== 'boolean')
                return `存档 AI 生物 ${String(c.id)} 侦查状态非法`;
            if (!Array.isArray(c.factionRep) ||
                !c.factionRep.every((entry) => Array.isArray(entry) && entry.length === 2 &&
                    Number.isInteger(entry[0]) && Number.isFinite(entry[1])))
                return `存档 AI 生物 ${String(c.id)} 阵营声望列表非法`;
            if (!Array.isArray(c.waypoints))
                return `存档 AI 生物 ${String(c.id)} 路径点列表非法`;
            if (c.encounterQueue != null && (!Array.isArray(c.encounterQueue) ||
                !c.encounterQueue.every((id) => Number.isInteger(id) && id > 0 &&
                    this.host.data.encounters.has(id as number))))
                return `存档 AI 生物 ${String(c.id)} 遭遇队列非法`;
            if (c.equipment != null) {
                const eq = c.equipment as Record<string, unknown>;
                if (typeof eq !== 'object' || Array.isArray(eq) || !eq.inventory ||
                    typeof eq.inventory !== 'object' ||
                    !Array.isArray((eq.inventory as { items?: unknown }).items) ||
                    !Array.isArray((eq.inventory as { slots?: unknown }).slots) ||
                    !Array.isArray((eq.inventory as { unplaced?: unknown }).unplaced))
                    return `存档 AI 生物 ${String(c.id)} 装备状态结构非法`;
                if (eq.templateId !== c.templateId)
                    return `存档 AI 生物 ${String(c.id)} 装备模板不一致`;
                const invErrors = validateAIInventoryPlain(
                    eq.inventory as Parameters<typeof validateAIInventoryPlain>[0], this.host.data);
                if (invErrors.length > 0)
                    return `存档 AI 生物 ${String(c.id)} 装备库存非法: ${invErrors[0]}`;
            }
        }
        return null;
    }

    private validateLoadMeta(metaRaw: unknown, snapRaw: Record<string, unknown>): string | null {
        if (!metaRaw || typeof metaRaw !== 'object') return '存档缺少角色元数据';
        const meta = metaRaw as Partial<PortSaveGame['meta']>;
        if (typeof meta.playerName !== 'string' || meta.playerName.length === 0)
            return '存档玩家名称非法';
        if (!Array.isArray(meta.skills) || !meta.skills.every((v) => typeof v === 'string'))
            return '存档技能元数据非法';
        if (!Array.isArray(meta.traits) || !meta.traits.every((v) => typeof v === 'string'))
            return '存档特质元数据非法';
        const skillIssue = this.validateSkillTraitMeta(meta.skills as string[], meta.traits as string[]);
        if (skillIssue) return skillIssue;
        if (!Array.isArray(meta.knownRecipeIds) ||
            !meta.knownRecipeIds.every((id) => Number.isInteger(id) && this.host.data.recipes.has(id)))
            return '存档已知配方元数据非法';
        if (!meta.startHex || !Number.isInteger(meta.startHex.x) || !Number.isInteger(meta.startHex.y) ||
            !this.grid.getTile(meta.startHex.x, meta.startHex.y))
            return '存档起始坐标非法';
        if (JSON.stringify(meta.skills) !== JSON.stringify(snapRaw.skills) ||
            JSON.stringify(meta.traits) !== JSON.stringify(snapRaw.traits) ||
            JSON.stringify(meta.knownRecipeIds) !== JSON.stringify(snapRaw.knownRecipeIds) ||
            JSON.stringify(meta.startHex) !== JSON.stringify(snapRaw.startHex))
            return '存档元数据与世界快照不一致';
        return null;
    }

    private serializeCombatSnapshot(snap: CombatWorldSnapshot): Record<string, unknown> {
        const invRaw = snap.inv as unknown as { items: Map<number, ItemInstance>; [key: string]: unknown };
        const inv = {
            ...invRaw,
            items: [...invRaw.items.entries()].map(([uid, item]) => {
                const { def: _def, ...rest } = item;
                void _def;
                return [uid, { ...rest, contents: [...item.contents], components: [...item.components],
                    ...(item.camp ? { camp: JSON.parse(JSON.stringify(item.camp)) as unknown } : {}) }];
            }),
        };
        const wounds = [...snap.wounds.entries()].map(([id, wound]) => {
            const w = wound as unknown as WoundRuntime;
            const { def: _def, ...rest } = w;
            void _def;
            return [id, { ...rest, conditions: [...w.conditions.entries()],
                conditionStartMs: [...w.conditionStartMs.entries()] }];
        });
        const ai = {
            ...snap.ai,
            creatures: snap.ai.creatures.map((c) => ({ ...c, factionRep: [...c.factionRep.entries()] })),
        };
        const { lastTensionMs: _lastTensionMs, ...persisted } = snap;
        void _lastTensionMs;
        return { ...persisted, inv, wounds, ai };
    }


    private validateSkillTraitMeta(skills: string[], traits: string[]): string | null {
        const data = this.host.data;
        const skillDefs = new Map(data.skills.map((d) => [d.id, d]));
        const flawDefs = new Map(data.flaws.map((d) => [d.id, d]));
        const validate = (values: string[], defs: Map<string, { id: string; group: number; sub: number; weight: number }>,
            label: string, group: number): string | null => {
            const seen = new Set<string>();
            for (const id of values) {
                if (seen.has(id)) return `存档${label} ${id} 重复`;
                seen.add(id);
                const def = defs.get(id);
                if (!def) {
                    const known = data.skillById(id);
                    if (known && known.group !== group)
                        return `存档${label} ${id} 类别非法：物品组 ${known.group} 不是${label}组 ${group}`;
                    return `存档${label} ${id} 不存在或不在角色创建${label}列表中`;
                }
                if (def.group !== group) return `存档${label} ${id} 类别非法：物品组 ${def.group} 不是 ${group}`;
            }
            return null;
        };
        const skillIssue = validate(skills, skillDefs, '技能', 91);
        if (skillIssue) return skillIssue;
        const traitIssue = validate(traits, flawDefs, '特质', 96);
        if (traitIssue) return traitIssue;
        const skillSet = new Set(skills);
        const traitSet = new Set(traits);
        const conflictFlaws = [0, 1, 2, 3, 11];
        const conflictSkills = [4, 7, 8, 9, 6];
        for (let i = 0; i < conflictFlaws.length; i++) {
            const sid = `91.${conflictSkills[i]}`;
            const tid = `96.${conflictFlaws[i]}`;
            if (skillSet.has(sid) && traitSet.has(tid))
                return `存档技能与特质组合冲突: ${sid} 与 ${tid}`;
        }
        let used = 0;
        let limit = data.budget;
        for (const id of skills) used += skillDefs.get(id)!.weight;
        for (const id of traits) limit += flawDefs.get(id)!.weight;
        if (used > limit + 1e-9)
            return `存档技能与特质点数不平衡: 使用 ${used} 超过上限 ${limit}`;
        return null;
    }

    private validateInventoryRaw(invRaw: Record<string, unknown>): string | null {
        const total = this.grid.totalTiles;
        const itemsRaw = invRaw.items;
        if (!Array.isArray(itemsRaw)) return '存档库存缺少物品列表 inv.items';
        const items = new Map<number, Record<string, unknown>>();
        for (let i = 0; i < itemsRaw.length; i++) {
            const entry = itemsRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2) return `存档库存 inv.items[${i}] 结构非法`;
            const uid = Number(entry[0]);
            const state = entry[1] as Record<string, unknown> | null;
            if (!Number.isInteger(uid) || uid < 0)
                return `存档库存 inv.items[${i}] UID 非法: ${String(entry[0])}`;
            if (items.has(uid)) return `存档库存 UID ${uid} 重复`;
            if (!state || typeof state !== 'object' || Array.isArray(state))
                return `存档库存 UID ${uid} 状态非法`;
            if (Number(state.uid) !== uid)
                return `存档库存 UID ${uid} 与物品字段 uid ${String(state.uid)} 不一致`;
            if (typeof state.defId !== 'string')
                return `存档库存 UID ${uid} 物品定义缺失: ${String(state.defId)}`;
            const def = resolveSavedItemDef(this.host.data, state.defId);
            if (!def) return `存档库存 UID ${uid} 物品定义缺失: ${String(state.defId)}`;
            if (typeof state.identified !== 'boolean')
                return `存档库存 UID ${uid} 的识别状态非法`;
            if (typeof state.desc !== 'string')
                return `存档库存 UID ${uid} 的物品描述非法`;
            if (!itemDescriptionMatchesState(def, state.identified, state.desc))
                return `存档库存 UID ${uid} 的物品描述与识别状态不一致`;
            items.set(uid, state);
        }
        const intArray = (value: unknown): value is number[] =>
            Array.isArray(value) && value.every((v) => Number.isInteger(v));
        const allowedSlots = new Set<number>([...INV_SLOT_ORDER, ...Object.keys(SLOT_DEFS).map(Number),
            ...WOUND_SLOT_IDS, GROUND_SLOT]);
        const slotsRaw = invRaw.slots;
        if (!Array.isArray(slotsRaw)) return '存档库存缺少装备槽列表 inv.slots';
        const slots = new Map<number, number[][]>();
        for (let i = 0; i < slotsRaw.length; i++) {
            const entry = slotsRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2) return `存档库存 inv.slots[${i}] 结构非法`;
            const slotIndex = entry[0];
            if (!Number.isInteger(slotIndex) || !allowedSlots.has(slotIndex))
                return `存档库存 inv.slots[${i}] 槽位非法: ${String(slotIndex)}`;
            if (slots.has(slotIndex)) return `存档库存 inv.slots 槽位 ${slotIndex} 重复`;
            const levelsRaw = entry[1];
            if (!Array.isArray(levelsRaw)) return `存档库存 inv.slots 槽位 ${slotIndex} 层级非法`;
            const levels: number[][] = [];
            const seenSlot = new Set<number>();
            for (let depth = 0; depth < levelsRaw.length; depth++) {
                const level = levelsRaw[depth];
                if (!intArray(level)) return `存档库存 inv.slots 槽位 ${slotIndex}/${depth} 物品 UID 列表非法`;
                for (const uid of level) {
                    if (seenSlot.has(uid))
                        return `存档库存 UID ${uid} 在槽位 ${slotIndex} 重复归属`;
                    seenSlot.add(uid);
                    const item = items.get(uid);
                    if (!item) return `存档库存 inv.slots 槽位 ${slotIndex}/${depth} 引用不存在的 UID ${uid}`;
                    if (item.slotIndex !== slotIndex || item.slotDepth !== depth)
                        return `存档库存 UID ${uid} 的槽位字段与 inv.slots 槽位 ${slotIndex}/${depth} 不一致`;
                }
                levels.push([...level]);
            }
            slots.set(slotIndex, levels);
        }
        for (const [uid, state] of items) {
            const parentUid = state.parentUid;
            if (parentUid !== null && parentUid !== undefined && !Number.isInteger(parentUid))
                return `存档库存 UID ${uid} 的 parentUid 非法: ${String(parentUid)}`;
            const slotIndex = state.slotIndex;
            if (slotIndex !== null && slotIndex !== undefined && !Number.isInteger(slotIndex))
                return `存档库存 UID ${uid} 的 slotIndex 非法: ${String(slotIndex)}`;
            const slotDepth = state.slotDepth;
            if (!Number.isInteger(slotDepth) || (slotDepth as number) < 0)
                return `存档库存 UID ${uid} 的 slotDepth 非法: ${String(slotDepth)}`;
            const componentOf = state.componentOf;
            if (componentOf !== null && componentOf !== undefined && !Number.isInteger(componentOf))
                return `存档库存 UID ${uid} 的 componentOf 非法: ${String(componentOf)}`;
            if (typeof state.unplaced !== 'boolean') return `存档库存 UID ${uid} 的 unplaced 字段非法`;
            const rotations = state.rotations;
            if (!Number.isInteger(rotations) || ![0, 90, 180, 270].includes(rotations as number))
                return `存档库存 UID ${uid} 的 rotations 非法: ${String(rotations)}`;
            const offsetX = state.offsetX;
            const offsetY = state.offsetY;
            if (!Number.isInteger(offsetX) || !Number.isInteger(offsetY) ||
                (offsetX as number) < 0 || (offsetY as number) < 0 ||
                (offsetX as number) % CAPACITY_PIXEL !== 0 || (offsetY as number) % CAPACITY_PIXEL !== 0)
                return `存档库存 UID ${uid} 的 offset 非法: (${String(offsetX)},${String(offsetY)})`;
            if (!intArray(state.contents)) return `存档库存 UID ${uid} 的 contents 列表非法`;
            if (!intArray(state.components)) return `存档库存 UID ${uid} 的 components 列表非法`;
            if (parentUid != null && !items.has(parentUid as number))
                return `存档库存 UID ${uid} 的 parentUid ${parentUid} 不存在`;
            if (componentOf != null && !items.has(componentOf as number))
                return `存档库存 UID ${uid} 的 componentOf ${componentOf} 不存在`;
            const declaredOwnership = [
                slotIndex != null ? `slotIndex ${slotIndex}` : null,
                parentUid != null ? `parentUid ${parentUid}` : null,
                state.unplaced === true ? 'unplaced' : null,
                componentOf != null ? `componentOf ${componentOf}` : null,
            ].filter((v): v is string => v != null);
            if (declaredOwnership.length > 1)
                return `存档库存 UID ${uid} 同时声明多种归属: ${declaredOwnership.join(' 与 ')}`;
            if (parentUid != null) {
                const parent = items.get(parentUid as number);
                if (!parent) return `存档库存 UID ${uid} 的 parentUid ${parentUid} 不存在`;
                if (slotIndex != null)
                    return `存档库存 UID ${uid} 同时存在 parentUid ${parentUid} 与 slotIndex ${slotIndex}`;
                if (!intArray(parent.contents) || !(parent.contents as number[]).includes(uid))
                    return `存档库存 UID ${uid} 未列入父容器 ${parentUid} 的 contents`;
            }
            if (slotIndex != null) {
                if (!allowedSlots.has(slotIndex as number))
                    return `存档库存 UID ${uid} 的 slotIndex ${slotIndex} 非法`;
                const levels = slots.get(slotIndex as number);
                if (!levels) return `存档库存 UID ${uid} 的 slotIndex ${slotIndex} 未在 inv.slots 中定义`;
                if ((slotDepth as number) >= levels.length ||
                    !levels[slotDepth as number].includes(uid))
                    return `存档库存 UID ${uid} 未列入槽位 ${slotIndex}/${slotDepth}`;
            }
            if (componentOf != null) {
                const owner = items.get(componentOf as number);
                if (!owner) return `存档库存 UID ${uid} 的 componentOf ${componentOf} 不存在`;
                if (!intArray(owner.components) || !(owner.components as number[]).includes(uid))
                    return `存档库存 UID ${uid} 未列入组件宿主 ${componentOf} 的 components`;
                if (parentUid != null || slotIndex != null || state.unplaced === true)
                    return `存档库存组件 UID ${uid} 不得同时拥有容器/槽位/unplaced 归属`;
            }
            const seenContents = new Set<number>();
            for (const childUid of state.contents as number[]) {
                if (seenContents.has(childUid))
                    return `存档库存 UID ${uid} 的 contents 重复列出 ${childUid}`;
                seenContents.add(childUid);
                const child = items.get(childUid);
                if (!child) return `存档库存 UID ${uid} 的 contents 引用不存在的物品 ${childUid}`;
                if (child.parentUid !== uid)
                    return `存档库存 UID ${uid} 的子物品 ${childUid} 的 parentUid ${String(child.parentUid)} 不一致`;
            }
            const seenComponents = new Set<number>();
            for (const componentUid of state.components as number[]) {
                if (seenComponents.has(componentUid))
                    return `存档库存 UID ${uid} 的 components 重复列出 ${componentUid}`;
                seenComponents.add(componentUid);
                const component = items.get(componentUid);
                if (!component) return `存档库存 UID ${uid} 的 components 引用不存在的物品 ${componentUid}`;
                if (component.componentOf !== uid)
                    return `存档库存 UID ${uid} 的组件 ${componentUid} 的 componentOf ${String(component.componentOf)} 不一致`;
            }
        }
        const ownerUidOf = (state: Record<string, unknown>): number | null =>
            state.componentOf != null ? state.componentOf as number :
                state.parentUid != null ? state.parentUid as number : null;
        for (const [uid] of items) {
            const seen = new Set<number>();
            let current: number | null = uid;
            while (current != null) {
                if (seen.has(current))
                    return `存档库存 UID ${uid} 的父子归属存在循环（含组件归属冲突 UID ${current}）`;
                seen.add(current);
                const item = items.get(current);
                if (!item) break;
                const owner = ownerUidOf(item);
                if (owner == null || !Number.isInteger(owner)) break;
                current = owner;
            }
        }
        const unplacedRaw = invRaw.unplaced;
        if (!intArray(unplacedRaw)) return '存档库存 unplaced 列表非法';
        const unplacedSet = new Set<number>();
        for (const uid of unplacedRaw) {
            if (unplacedSet.has(uid)) return `存档库存 unplaced 重复列出 UID ${uid}`;
            unplacedSet.add(uid);
            const item = items.get(uid);
            if (!item) return `存档库存 unplaced 引用不存在的 UID ${uid}`;
            if (item.unplaced !== true) return `存档库存 UID ${uid} 未标记 unplaced 却列入 unplaced`;
        }
        for (const [uid, state] of items) {
            if (state.unplaced === true && !unplacedSet.has(uid))
                return `存档库存 UID ${uid} 标记 unplaced 但未列入 unplaced`;
        }
        const rootContainerUids = new Set<number>();
        const validateContainerList = (raw: unknown, field: string): string | null => {
            if (!Array.isArray(raw)) return `存档库存缺少容器列表 inv.${field}`;
            const keys = new Set<string>();
            for (let i = 0; i < raw.length; i++) {
                const entry = raw[i];
                if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string')
                    return `存档库存 inv.${field}[${i}] 结构非法`;
                const key = entry[0];
                const uid = entry[1];
                if (keys.has(key)) return `存档库存 inv.${field} 键 ${key} 重复`;
                keys.add(key);
                const match = /^(\d+),(\d+)$/.exec(key);
                if (!match || !this.grid.getTile(Number(match[1]), Number(match[2])))
                    return `存档库存 inv.${field} 坐标键非法: ${key}`;
                if (!Number.isInteger(uid)) return `存档库存 inv.${field} 容器 UID 非法: ${String(uid)}`;
                const container = items.get(uid);
                if (!container) return `存档库存 inv.${field} 引用不存在的容器 UID ${uid}`;
                if (rootContainerUids.has(uid)) return `存档库存容器 UID ${uid} 重复归属`;
                if (container.parentUid != null || container.slotIndex != null ||
                    container.unplaced === true || container.componentOf != null)
                    return `存档库存根容器 UID ${uid} 不得同时拥有父容器/槽位/unplaced/组件归属`;
                rootContainerUids.add(uid);
            }
            return null;
        };
        const groundIssue = validateContainerList(invRaw.groundContainers, 'groundContainers');
        if (groundIssue) return groundIssue;
        const siteIssue = validateContainerList(invRaw.siteContainers, 'siteContainers');
        if (siteIssue) return siteIssue;
        const avail = invRaw.availCampContainerUid;
        if (avail != null) {
            if (!Number.isInteger(avail)) return `存档库存 availCampContainerUid 非法: ${String(avail)}`;
            const container = items.get(avail as number);
            if (!container) return `存档库存 availCampContainerUid 引用不存在的 UID ${String(avail)}`;
            if (rootContainerUids.has(avail as number)) return `存档库存容器 UID ${String(avail)} 重复归属`;
            if (container.parentUid != null || container.slotIndex != null ||
                container.unplaced === true || container.componentOf != null)
                return `存档库存根容器 UID ${String(avail)} 不得同时拥有父容器/槽位/unplaced/组件归属`;
            rootContainerUids.add(avail as number);
        }
        const tileCampsRaw = invRaw.tileCamps;
        if (!Array.isArray(tileCampsRaw)) return '存档库存缺少营地列表 inv.tileCamps';
        const tileCamps = new Map<number, number[]>();
        const listedCampUids = new Set<number>();
        for (let i = 0; i < tileCampsRaw.length; i++) {
            const entry = tileCampsRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2) return `存档库存 inv.tileCamps[${i}] 结构非法`;
            const hexIdx = entry[0];
            if (!Number.isInteger(hexIdx) || hexIdx < 0 || hexIdx >= total)
                return `存档库存 inv.tileCamps[${i}] 地块索引非法: ${String(hexIdx)}`;
            if (tileCamps.has(hexIdx)) return `存档库存 inv.tileCamps 地块 ${hexIdx} 重复`;
            if (!intArray(entry[1])) return `存档库存 inv.tileCamps[${hexIdx}] 营地 UID 列表非法`;
            const list: number[] = [];
            const local = new Set<number>();
            for (const uid of entry[1]) {
                if (local.has(uid)) return `存档库存 inv.tileCamps[${hexIdx}] 重复列出营地 UID ${uid}`;
                local.add(uid);
                if (listedCampUids.has(uid)) return `存档库存营地 UID ${uid} 重复归属多个地块`;
                listedCampUids.add(uid);
                const camp = items.get(uid);
                if (!camp) return `存档库存 inv.tileCamps[${hexIdx}] 引用不存在的 UID ${uid}`;
                if (!camp.camp || typeof camp.camp !== 'object')
                    return `存档库存 inv.tileCamps[${hexIdx}] 的 UID ${uid} 不是营地物品`;
                list.push(uid);
            }
            tileCamps.set(hexIdx, list);
        }
        const campHomeRaw = invRaw.campHomeHex;
        if (!Array.isArray(campHomeRaw)) return '存档库存缺少营地归属 inv.campHomeHex';
        const campHome = new Map<number, number>();
        for (let i = 0; i < campHomeRaw.length; i++) {
            const entry = campHomeRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2 || !Number.isInteger(entry[0]) || !Number.isInteger(entry[1]))
                return `存档库存 inv.campHomeHex[${i}] 结构非法`;
            const [uid, hexIdx] = entry as [number, number];
            if (campHome.has(uid)) return `存档库存 inv.campHomeHex 营地 UID ${uid} 重复`;
            campHome.set(uid, hexIdx);
            const camp = items.get(uid);
            if (!camp) return `存档库存 inv.campHomeHex 引用不存在的 UID ${uid}`;
            if (!camp.camp) return `存档库存 inv.campHomeHex 的 UID ${uid} 不是营地物品`;
            if (!tileCamps.get(hexIdx)?.includes(uid))
                return `存档库存 inv.campHomeHex 营地 UID ${uid} 与地块 ${hexIdx} 的 tileCamps 不一致`;
        }
        for (const [hexIdx, list] of tileCamps) {
            for (const uid of list) {
                if (campHome.get(uid) !== hexIdx)
                    return `存档库存营地 UID ${uid} 的 campHomeHex ${String(campHome.get(uid))} 与 tileCamps 地块 ${hexIdx} 不一致`;
            }
        }
        const knownRaw = invRaw.campKnownIndices;
        if (!Array.isArray(knownRaw)) return '存档库存缺少已知营地索引 inv.campKnownIndices';
        const knownKeys = new Set<number>();
        for (let i = 0; i < knownRaw.length; i++) {
            const entry = knownRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2 || !Number.isInteger(entry[0]) || !intArray(entry[1]))
                return `存档库存 inv.campKnownIndices[${i}] 结构非法`;
            const hexIdx = entry[0] as number;
            if (hexIdx < 0 || hexIdx >= total || knownKeys.has(hexIdx))
                return `存档库存 inv.campKnownIndices 地块索引非法或重复: ${hexIdx}`;
            knownKeys.add(hexIdx);
            const camps = tileCamps.get(hexIdx) ?? [];
            for (const idx of entry[1] as number[]) {
                if (idx < 0 || idx >= camps.length)
                    return `存档库存 inv.campKnownIndices 地块 ${hexIdx} 索引越界: ${idx}`;
            }
        }
        const markersRaw = invRaw.campMarkers;
        if (!intArray(markersRaw)) return '存档库存 campMarkers 列表非法';
        const markerSet = new Set<number>();
        for (const idx of markersRaw) {
            if (idx < 0 || idx >= total) return `存档库存 campMarkers 地块索引非法: ${idx}`;
            if (markerSet.has(idx)) return `存档库存 campMarkers 地块 ${idx} 重复`;
            markerSet.add(idx);
        }
        for (const [uid] of items) {
            const seen = new Set<number>();
            let current: number | null = uid;
            let terminal: Record<string, unknown> | null = null;
            let terminalUid: number | null = null;
            while (current != null) {
                if (seen.has(current)) return `存档库存 UID ${uid} 的归属链存在循环（冲突 UID ${current}）`;
                seen.add(current);
                const item = items.get(current);
                if (!item) break;
                const owner = ownerUidOf(item);
                if (owner == null) { terminal = item; terminalUid = current; break; }
                current = owner;
            }
            const validRoot = terminal != null && terminalUid != null &&
                (terminal.slotIndex != null || terminal.unplaced === true ||
                    rootContainerUids.has(terminalUid) || listedCampUids.has(terminalUid));
            if (!validRoot) {
                if (terminalUid === uid)
                    return `存档库存 UID ${uid} 无合法归属（既不在槽位/容器/营地，也未标记 unplaced）`;
                return `存档库存 UID ${uid} 的归属链终点 UID ${String(terminalUid)} 无合法归属`;
            }
        }
        const nextUid = invRaw.nextUid;
        if (!Number.isInteger(nextUid) || (nextUid as number) < 0)
            return `存档库存 nextUid 非法: ${String(nextUid)}`;
        for (const uid of items.keys()) {
            if (uid >= (nextUid as number))
                return `存档库存 UID ${uid} 不小于 nextUid ${String(nextUid)}`;
        }
        const possessRaw = invRaw.possessApplied;
        if (!Array.isArray(possessRaw)) return '存档库存 possessApplied 列表非法';
        const possessSeen = new Set<number>();
        for (let i = 0; i < possessRaw.length; i++) {
            const entry = possessRaw[i];
            if (!Array.isArray(entry) || entry.length !== 2 || !Number.isInteger(entry[0]) ||
                !Number.isInteger(entry[1]))
                return `存档库存 inv.possessApplied[${i}] 结构非法`;
            if (possessSeen.has(entry[0])) return `存档库存 inv.possessApplied 条件 ${entry[0]} 重复`;
            possessSeen.add(entry[0]);
        }
        return null;
    }

    private deserializeCombatSnapshot(raw: Record<string, unknown>): CombatWorldSnapshot {
        const invRaw = raw.inv as { items: [number, Record<string, unknown>][]; [key: string]: unknown };
        const items = new Map<number, ItemInstance>();
        for (const entry of invRaw.items) {
            const uid = Number(entry[0]);
            const state = entry[1];
            const defId = String(state.defId);
            const def = resolveSavedItemDef(this.host.data, defId);
            if (!def) throw Error(`存档物品定义缺失: ${defId} (uid=${uid})`);
            items.set(uid, {
                ...(state as unknown as ItemInstance), uid, def, defId,
                contents: [...(state.contents as number[])],
                components: [...(state.components as number[])],
            });
        }
        const inv = { ...invRaw, items } as unknown as CombatWorldSnapshot['inv'];
        const wounds = new Map<number, WoundRuntime>();
        for (const entry of raw.wounds as [number, Record<string, unknown>][]) {
            const w = entry[1];
            wounds.set(Number(entry[0]), {
                ...(w as unknown as WoundRuntime),
                conditions: new Map((w.conditions as [number, number][]) ?? []),
                conditionStartMs: new Map((w.conditionStartMs as [number, number][]) ?? []),
            });
        }
        const aiRaw = raw.ai as { creatures: Record<string, unknown>[]; forbidden: [string, number][]; nextId: number };
        const ai = {
            ...aiRaw,
            creatures: aiRaw.creatures.map((c) => ({
                ...(c as unknown as MapCreature),
                immunities: Array.isArray(c.immunities) ? [...(c.immunities as number[])] : [],
                factionRep: new Map((c.factionRep as [number, number][]) ?? []),
                encounterQueue: Array.isArray(c.encounterQueue)
                    ? (c.encounterQueue as number[]).filter((id) => Number.isInteger(id) && id > 0)
                    : [],
            })),
        } as unknown as CombatWorldSnapshot['ai'];
        const crippledRaw = raw.crippled;
        const crippled = Array.isArray(crippledRaw)
            ? crippledRaw.map(Number).filter((v) => Number.isInteger(v) && v >= 1 && v <= 4)
            : [];
        return { ...(raw as unknown as CombatWorldSnapshot), crippled,
            lastTensionMs: this.monotonicNow(), inv, wounds, ai };
    }

    private buildPortSavePayload(): PortSaveGame {
        const snap = this.captureCombatWorldSnapshot();
        const preserved = this.preservedSave;
        const meta = {
            playerName: this.playerName,
            skills: [...(this.host.skills ?? [])],
            traits: [...(this.host.traits ?? [])],
            knownRecipeIds: [...(this.host.knownRecipeIds ?? [])],
            startHex: { ...this.host.startHex },
        };
        const migration: SaveMigrationMeta = preserved
            ? { ...preserved.migration, schema: 2, unknownKeys: { ...preserved.migration.unknownKeys } }
            : { schema: 2, history: [], defaultsApplied: [], unknownKeys: { topLevel: [], meta: [], map: [], snapshot: [] } };
        return {
            ...(preserved?.topLevel ?? {}),
            portSaveVersion: CURRENT_PORT_SAVE_VERSION,
            savedAt: { ...this.host.date },
            meta: { ...(preserved?.meta ?? {}), ...meta },
            map: { ...(preserved?.map ?? {}), ...this.captureMapState() },
            snapshot: { ...this.serializeCombatSnapshot(snap), ...(preserved?.snapshot ?? {}) },
            messages: this.messages.map((m) => ({ ...m })),
            unsupportedWorld: [...this.unsupported],
            migration,
        };
    }

    runCombatTransactionSave(options: { fault?: 'apply-throw' | 'validate-fail' | 'write-fail' } = {}): {
        record: CombatTransactionRecord; save: PortSaveWrite | null; rngCursor: number;
    } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const rawBefore = this.host.readSaveGameRaw ? this.host.readSaveGameRaw() : null;
        let payload: PortSaveGame | null = null;
        let rawOut = '';
        const result = runCombatTransaction<{ payload: PortSaveGame; raw: string }>({
            kind: 'save-game', action: 'save-game', rng,
            capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                if (this.host.alive === false || this.host.gameOver)
                    return { ok: false, reason: '玩家已死亡或处于 GameOver，不能保存' };
                if (this.battle)
                    return { ok: false, reason: '战斗进行中：Battle/CombatPair 未持久化，存档已安全阻断，未写入部分存档' };
                if (this.battleEntry)
                    return { ok: false, reason: '存在战斗入口/接触未结算，存档已安全阻断，未写入部分存档' };
                if (this.blocked && this.blocked.kind === 'combat')
                    return { ok: false, reason: '战斗阻断未结算，存档已安全阻断，未写入部分存档' };
                if (this.blocked)
                    return { ok: false, reason: '存在未结算世界事件，存档已安全阻断，未写入部分存档' };
                if (this.pendingWorldEncounter)
                    return { ok: false, reason: '存在未结算世界遭遇，存档已安全阻断，未写入部分存档' };
                if (this.combatEncounterQueue.length > 0 || this.pendingEncounters.length > 0)
                    return { ok: false, reason: '存在未结算战斗遭遇，存档已安全阻断，未写入部分存档' };
                if (!this.host.writeSaveGameRaw) return { ok: false, reason: '宿主不支持写入存档' };
                const built = this.buildPortSavePayload();
                const raw = JSON.stringify({ objSG: built });
                return { ok: true, value: { payload: built, raw } };
            },
            apply: (value) => {
                payload = value.payload;
                rawOut = value.raw;
                if (options.fault === 'write-fail') {
                    this.host.writeSaveGameRaw!('{"objSG":');
                    throw Error('模拟存档写入中断');
                }
                this.host.writeSaveGameRaw!(value.raw);
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!this.host.readSaveGameRaw) return '宿主不支持读取存档校验';
                const raw = this.host.readSaveGameRaw();
                if (raw !== value.raw) return '存档写入内容不一致';
                let parsed: { objSG?: PortSaveGame } | null = null;
                try {
                    parsed = JSON.parse(raw) as { objSG?: PortSaveGame };
                } catch {
                    return '存档 JSON 无法解析';
                }
                const obj = parsed?.objSG;
                if (!obj || obj.portSaveVersion !== CURRENT_PORT_SAVE_VERSION) return '存档版本/结构校验失败';
                if (!obj.migration || obj.migration.schema !== 2) return '存档迁移元数据结构校验失败';
                const snap = obj.snapshot;
                if (snap.battle !== null || snap.battleEntry !== null)
                    return '存档不得包含活动 Battle/CombatPair';
                if (snap.alive === false || snap.gameOver != null)
                    return '存档不得包含 GameOver 状态';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.host.restoreSaveGameRaw?.(rawBefore);
            },
            detail: () => ({
                key: 'nsSGv1', bytes: rawOut.length,
                savedAt: payload?.savedAt ?? null,
                portSaveVersion: payload?.portSaveVersion ?? null,
                migrationHistory: payload?.migration?.history ?? [],
                battlePersisted: false, combatantsPersisted: false,
                payload: payload ? { meta: payload.meta, messages: payload.messages.length } : null,
            }),
            commitReason: '提交存档事务：战斗进行中/未结算战斗入口原子阻断且不写入部分存档；仅保存非战斗世界快照（AI 伤口/条件/声望/装备、库存/弹药/耐久、地面/营地掉落、时间/回合/日志），不持久化 Battle/CombatPair',
        });
        this.recordCombatTransaction(result.record);
        return {
            record: result.record,
            save: result.record.status === 'committed' && payload
                ? { key: 'nsSGv1', raw: rawOut, bytes: rawOut.length, payload }
                : null,
            rngCursor: result.rngCursor,
        };
    }

    runCombatTransactionLoad(rawOverride?: string, options: { fault?: 'apply-throw' | 'validate-fail' | 'migration-fail' } = {}): {
        record: CombatTransactionRecord; load: PortSaveLoad | null; rngCursor: number;
    } {
        const rng = makeArrayRng([]);
        const snapshotBefore = this.captureCombatWorldSnapshot();
        const mapBefore = this.captureMapState();
        const messagesBefore = this.messages.map((m) => ({ ...m }));
        const unsupportedBefore = [...this.unsupported];
        let rawBefore: string | null = null;
        try { rawBefore = this.host.readSaveGameRaw ? this.host.readSaveGameRaw() : null; } catch { rawBefore = null; }
        let payload: PortSaveGame | null = null;
        let rawIn = '';
        let restoreInfo: PortSaveLoad['restored'] | null = null;
        let migrationReport: SaveMigrationReport | null = null;
        let preservedOutcome: (PreservedSaveFields & { migration: SaveMigrationMeta }) | null = null;
        const preservedBefore = this.preservedSave
            ? JSON.parse(JSON.stringify(this.preservedSave)) as PreservedSaveFields & { migration: SaveMigrationMeta }
            : null;
        const result = runCombatTransaction<{ payload: PortSaveGame; snapshot: CombatWorldSnapshot; raw: string }>({
            kind: 'load-game', action: 'load-game', rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                if (this.battle || (this.blocked && this.blocked.kind === 'combat') ||
                    this.combatEncounterQueue.length > 0)
                    return { ok: false, reason: '战斗进行中不能读取存档，避免覆盖未保存的战斗状态' };
                const raw = rawOverride ?? (this.host.readSaveGameRaw ? this.host.readSaveGameRaw() : null);
                if (raw == null) return { ok: false, reason: '未找到可读取的存档' };
                let parsed: unknown;
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    return { ok: false, reason: '存档损坏，无法解析 JSON' };
                }
                const obj = parsed && typeof parsed === 'object'
                    ? (parsed as { objSG?: unknown }).objSG : undefined;
                if (!obj || typeof obj !== 'object') return { ok: false, reason: '存档缺少 objSG 数据' };
                const migrated = migratePortSaveObject(obj);
                if (!migrated.ok) return { ok: false, reason: migrated.reason };
                if (options.fault === 'migration-fail') return { ok: false, reason: '存档迁移失败（模拟）' };
                const data = migrated.data as unknown as Partial<PortSaveGame>;
                if (!data.snapshot || typeof data.snapshot !== 'object')
                    return { ok: false, reason: '存档缺少世界快照' };
                const snapRaw = data.snapshot as Record<string, unknown>;
                migrationReport = migrated.report;
                preservedOutcome = { ...migrated.preserved, migration: migrated.migration };
                if (snapRaw.battle !== null || snapRaw.battleEntry !== null)
                    return { ok: false, reason: '存档包含未支持的 Battle/CombatPair 状态，不能恢复' };
                if (snapRaw.blocked != null)
                    return { ok: false, reason: '存档包含未结算世界事件，未支持恢复' };
                if (snapRaw.pendingWorldEncounter != null)
                    return { ok: false, reason: '存档包含未结算世界遭遇队列，未支持恢复' };
                if ((Array.isArray(snapRaw.pendingEncounters) && snapRaw.pendingEncounters.length > 0) ||
                    (Array.isArray(snapRaw.combatEncounterQueue) && snapRaw.combatEncounterQueue.length > 0))
                    return { ok: false, reason: '存档包含未结算遭遇队列，未支持恢复' };
                if (snapRaw.alive === false || snapRaw.gameOver != null)
                    return { ok: false, reason: '存档为死亡/GameOver 状态，未支持恢复' };
                if (!snapRaw.inv || !Array.isArray((snapRaw.inv as { items?: unknown }).items) ||
                    !Array.isArray(snapRaw.wounds) || !snapRaw.ai ||
                    !Array.isArray((snapRaw.ai as { creatures?: unknown }).creatures))
                    return { ok: false, reason: '存档世界快照结构不完整' };
                for (const c of (snapRaw.ai as { creatures: Record<string, unknown>[] }).creatures) {
                    if (c && typeof c === 'object' && c.encounterQueue == null) c.encounterQueue = [];
                }
                const mapIssue = this.validateMapState(data.map);
                if (mapIssue) return { ok: false, reason: mapIssue };
                const snapIssue = this.validateSnapshotRestoration(snapRaw);
                if (snapIssue) return { ok: false, reason: snapIssue };
                const metaIssue = this.validateLoadMeta(data.meta, snapRaw);
                if (metaIssue) return { ok: false, reason: metaIssue };
                if (data.messages != null && (!Array.isArray(data.messages) ||
                    !data.messages.every((m) => m && typeof m === 'object' && typeof m.text === 'string')))
                    return { ok: false, reason: '存档消息记录结构非法' };
                if (data.unsupportedWorld != null && (!Array.isArray(data.unsupportedWorld) ||
                    !data.unsupportedWorld.every((v) => typeof v === 'string')))
                    return { ok: false, reason: '存档未支持记录结构非法' };
                try {
                    const snapshot = this.deserializeCombatSnapshot(snapRaw);
                    payload = data as PortSaveGame;
                    rawIn = raw;
                    return { ok: true, value: { payload: payload!, snapshot, raw } };
                } catch (error) {
                    return { ok: false, reason: '存档快照无法恢复: ' +
                        (error instanceof Error ? error.message : String(error)) };
                }
            },
            apply: (value) => {
                this.restoreMapTerrain(value.payload.map);
                this.restoreCombatWorldSnapshot(value.snapshot);
                this.preservedSave = preservedOutcome ? JSON.parse(JSON.stringify(preservedOutcome)) : null;
                const meta = value.payload.meta;
                if (meta) {
                    if (this.host.skills && Array.isArray(meta.skills))
                        this.host.skills.splice(0, this.host.skills.length, ...meta.skills);
                    if (this.host.traits && Array.isArray(meta.traits))
                        this.host.traits.splice(0, this.host.traits.length, ...meta.traits);
                    if (this.host.knownRecipeIds && Array.isArray(meta.knownRecipeIds))
                        this.host.knownRecipeIds.splice(0, this.host.knownRecipeIds.length, ...meta.knownRecipeIds);
                    if (this.host.startHex && meta.startHex) Object.assign(this.host.startHex, meta.startHex);
                }
                const messages = Array.isArray(value.payload.messages) ? value.payload.messages : [];
                this.messages.splice(0, this.messages.length, ...messages.map((m) => ({ ...m })));
                const unsupported = Array.isArray(value.payload.unsupportedWorld) ? value.payload.unsupportedWorld : [];
                this.unsupported.splice(0, this.unsupported.length, ...unsupported);
                if (this.host.unsupportedWorld && this.host.unsupportedWorld !== this.unsupported) {
                    this.host.unsupportedWorld.splice(0, this.host.unsupportedWorld.length, ...unsupported);
                }
                restoreInfo = {
                    date: { ...this.host.date }, turns: this.turns, movesLeft: this.movesLeft,
                    battlePresent: this.battle !== null,
                };
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (this.battle !== null) return '读档后不得存在 Battle/CombatPair';
                if (this.battleEntry !== null) return '读档后不得存在 battleEntry';
                const currentSerialized = this.serializeCombatSnapshot(this.captureCombatWorldSnapshot());
                if (JSON.stringify(pickKnownSnapshot(currentSerialized)) !== JSON.stringify(pickKnownSnapshot(value.payload.snapshot)))
                    return '读档后世界快照与存档不一致';
                if (JSON.stringify(this.captureMapState()) !== JSON.stringify(pickKnownMap(value.payload.map)))
                    return '读档后地图地形与存档不一致';
                const meta = value.payload.meta;
                if (JSON.stringify([...(this.host.skills ?? [])]) !== JSON.stringify(meta.skills) ||
                    JSON.stringify([...(this.host.traits ?? [])]) !== JSON.stringify(meta.traits) ||
                    JSON.stringify([...(this.host.knownRecipeIds ?? [])]) !== JSON.stringify(meta.knownRecipeIds) ||
                    JSON.stringify(this.host.startHex) !== JSON.stringify(meta.startHex))
                    return '读档后角色元数据与存档不一致';
                const messages = Array.isArray(value.payload.messages) ? value.payload.messages : [];
                if (JSON.stringify(this.messages) !== JSON.stringify(messages))
                    return '读档后消息记录不一致';
                return null;
            },
            restore: () => {
                this.restoreMapTerrain(mapBefore);
                this.restoreCombatWorldSnapshot(snapshotBefore);
                this.messages.splice(0, this.messages.length, ...messagesBefore);
                this.unsupported.splice(0, this.unsupported.length, ...unsupportedBefore);
                this.preservedSave = preservedBefore;
                if (this.host.restoreSaveGameRaw) this.host.restoreSaveGameRaw(rawBefore);
                this.recomputeStats();
            },
            detail: (value) => ({
                key: 'nsSGv1', bytes: rawIn.length,
                restored: restoreInfo,
                migration: migrationReport,
                payload: value ? {
                    savedAt: value.payload.savedAt, meta: value.payload.meta,
                    battlePersisted: (value.payload.snapshot as Record<string, unknown>).battle != null,
                } : null,
            }),
            commitReason: '提交读档事务：从 nsSGv1 的 objSG 恢复非战斗世界快照（玩家/AI/库存/弹药/耐久/伤口/条件/声望/装备/地面营地掉落/时间回合/日志），不重放攻击或掉落，不重复扣弹药/写伤口/推进时间；无效或战斗中存档原子拒绝',
        });
        this.recordCombatTransaction(result.record);
        return {
            record: result.record,
            load: result.record.status === 'committed' && payload && restoreInfo && migrationReport
                ? { key: 'nsSGv1', raw: rawIn, bytes: rawIn.length, payload, migration: migrationReport, restored: restoreInfo }
                : null,
            rngCursor: result.rngCursor,
        };
    }

    private saveHasObjSg(raw: string | null): boolean {
        if (raw == null) return false;
        try {
            const parsed = JSON.parse(raw) as { objSG?: unknown } | null;
            return !!(parsed && typeof parsed === 'object' && parsed.objSG != null);
        } catch {
            return false;
        }
    }

    private playerDeathPreflight(): { ok: true; value: PlayerDeathPreflightData } |
        { ok: false; reason: string; detail?: Record<string, unknown> } {
        const host = this.host;
        const data = host.data;
        if (host.gameStats || host.gameOver) {
            return { ok: false, reason: 'GameOver 已结算，不能重复进入玩家死亡结算' };
        }
        const active = [...host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
        const unknown = active.find((id) => !data.conditions.has(id));
        if (unknown != null) {
            return { ok: false, reason: `玩家存在未定义条件 ${unknown}，不能进入 GameOver` };
        }
        const conditionsBefore = [...active].sort((a, b) => a - b);
        const fatalConditions = conditionsBefore.filter((id) => data.conditions.get(id)?.fatal);
        const fatalDescriptions = fatalConditions
            .map((id) => (data.conditions.get(id)?.desc ?? '').replace(/<us>/gi, this.playerName));
        const fatalDescriptionText = fatalDescriptions.join('\n');
        const blood = host.vitals.blood;
        const bloodNonPositive = !(blood > 0);
        if (fatalConditions.length === 0 && !bloodNonPositive) {
            return { ok: false, reason: '玩家未处于致命条件或生命体征归零状态，不能进入 GameOver' };
        }
        const battle = this.battle;
        let battleBefore: BattlePlayerDeathSettlement['battleBefore'];
        let aiCreatureId: number | null = null;
        if (battle) {
            if (battle.combatants.length !== 2 || battle.pairs.length !== 2) {
                return { ok: false, reason: '阶段二十七仅支持单玩家单 AI 的玩家死亡结算' };
            }
            const playerActor = battle.combatants.find((a) => a.id === 'player');
            const aiActor = battle.combatants.find((a) => a.id.startsWith('ai:'));
            if (!playerActor || !aiActor || aiActor.creatureId == null) {
                return { ok: false, reason: '玩家死亡结算的战斗者配对未解析' };
            }
            if (this.currentHex.col !== battle.tile.x || this.currentHex.row !== battle.tile.y) {
                return { ok: false, reason: '战场地块与当前地块不一致' };
            }
            const c = this.ai.creatures.find((v) => `ai:${v.id}` === aiActor.id);
            if (!c || c.id !== aiActor.creatureId) {
                return { ok: false, reason: '目标不是真实同格 AI 生物' };
            }
            const unknownAi = c.conditions.find((id) => !data.conditions.has(id));
            if (unknownAi != null) {
                return { ok: false, reason: `AI 存在未定义条件 ${unknownAi}，不能结算玩家死亡` };
            }
            const aiFatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
            if (aiFatal.length > 0 || !(c.vitals.blood > 0)) {
                return { ok: false, reason: 'AI 同时处于死亡状态，多死亡顺序尚未实现' };
            }
            battleBefore = {
                present: true,
                combatants: battle.combatants.map((a) => a.id),
                pairCount: battle.pairs.length,
                roundsResolved: battle.roundsResolved,
                aiId: aiActor.id,
                aiConditionsBefore: [...c.conditions],
            };
            aiCreatureId = c.id;
        } else {
            battleBefore = { present: false, combatants: [], pairCount: 0, roundsResolved: 0, aiId: null, aiConditionsBefore: [] };
        }
        if (this.pendingWorldEncounter)
            return { ok: false, reason: '存在待处理遭遇队列，阶段二十七不能结算玩家死亡' };
        const pendingBad = this.pendingEncounters.find((id) => id !== 236);
        if (pendingBad != null) {
            return { ok: false, reason: `存在未实现遭遇 ${pendingBad}，阶段二十七不能结算玩家死亡` };
        }
        const queueBad = this.combatEncounterQueue.find((id) => id !== 236);
        if (queueBad != null) {
            return { ok: false, reason: `战斗遭遇队列包含未实现遭遇 ${queueBad}，阶段二十七不能结算玩家死亡` };
        }
        let saveRawBefore: string | null = null;
        if (host.readSaveGameRaw) {
            try {
                saveRawBefore = host.readSaveGameRaw();
            } catch (error) {
                return { ok: false, reason: error instanceof Error ? error.message : String(error) };
            }
        }
        const saveExistedBefore = this.saveHasObjSg(saveRawBefore);
        const deathReason = (host.alive === false && host.deathReason)
            ? host.deathReason
            : (fatalDescriptionText || '生命体征归零');
        void deathReason;
        return { ok: true, value: {
            playerName: this.playerName,
            fatalConditions,
            fatalDescriptions,
            fatalDescriptionText,
            blood,
            bloodNonPositive,
            conditionsBefore,
            battleBefore,
            aiCreatureId,
            saveRawBefore,
            saveExistedBefore,
        } };
    }

    private applyPlayerDeathSettlement(value: PlayerDeathPreflightData,
        rollsSupplied: number[], saveDeleteFault: boolean): BattlePlayerDeathSettlement {
        const host = this.host;
        const data = host.data;
        const steps: BattlePlayerDeathStep[] = [];
        const aliveBefore = host.alive !== false;
        const deathReason = value.fatalDescriptionText
            || ((host.alive === false && host.deathReason) ? host.deathReason : '生命体征归零');
        host.alive = false;
        host.deathReason = deathReason;
        steps.push({
            step: 'alive-setter', as3: 'src/Creature.as:2279', ok: true,
            detail: 'Creature.Alive setter：致命条件/血归零触发 Alive=false；有战场时立即 KillCreature，否则标记 killQueue。',
            state: { aliveBefore, alive: false, deathReason, fatalConditions: value.fatalConditions, blood: value.blood },
        });
        steps.push({
            step: 'player-killcreature', as3: 'src/Player.as:147', ok: true,
            detail: 'Player.KillCreature：置 m_bCondQueue=true，调用 Creature.KillCreature 后再调用 PlayState.UpdatePlayer；死亡后条件增删全部进入条件队列，不直接应用。',
            state: { conditionQueueModeled: true, fatalConditions: value.fatalConditions },
        });
        steps.push({
            step: 'creature-killcreature', as3: 'src/Creature.as:761', ok: true,
            detail: 'Creature.KillCreature：m_bAlive=false/m_bKillQueue=false/visible=false，从 Battle 与 hex 移除；玩家当前 hex GroundObject 与原版当前 hex 相同，ground/camp 槽位不转交。',
            state: { alive: false, removedFromHex: true, socketedTransferred: 0,
                conditions: [...value.conditionsBefore], wounds: host.wounds.snapshot().length },
        });
        const battleBefore = value.battleBefore;
        let aiCleanup: BattlePlayerDeathSettlement['aiCleanup'] = null;
        const battle = this.battle;
        if (battle) {
            const playerIndex = battle.combatants.findIndex((a) => a.id === 'player');
            if (playerIndex < 0) throw Error('玩家不在 Battle 战斗者列表');
            battle.combatants.splice(playerIndex, 1);
            const keptPairs = battle.pairs.filter((p) => p.us !== 'player' && p.them !== 'player');
            battle.pairs.splice(0, battle.pairs.length, ...keptPairs);
            if (value.battleBefore.aiId) {
                const c = this.ai.creatures.find((v) => `ai:${v.id}` === value.battleBefore.aiId);
                if (!c) throw Error('战场 AI 不在 CreatureWorld 列表');
                const aiActor = battle.combatants.find((a) => a.id === value.battleBefore.aiId);
                if (aiActor) {
                    aiActor.exitBattle = 0;
                    aiActor.moveId = null;
                    aiActor.targetId = null;
                    aiActor.moveLastId = null;
                    aiActor.targetLastId = null;
                }
                let condition376Added = false;
                if (!c.conditions.includes(376)) {
                    c.conditions.push(376);
                    condition376Added = true;
                }
                const postCombatIds = [...data.conditions.values()]
                    .filter((d) => d.removePostCombat).map((d) => d.id).sort((a, b) => a - b);
                const removedPostCombat: number[] = [];
                for (const cid of postCombatIds) {
                    let guard = 0;
                    while (c.conditions.includes(cid) && guard++ < 16) {
                        c.conditions.splice(c.conditions.indexOf(cid), 1);
                        removedPostCombat.push(cid);
                        if (c.conditionStartMs) delete (c.conditionStartMs as Record<number, number>)[cid];
                    }
                }
                let removed506 = false;
                let guard506 = 0;
                while (c.conditions.includes(506) && guard506++ < 16) {
                    c.conditions.splice(c.conditions.indexOf(506), 1);
                    removed506 = true;
                    if (c.conditionStartMs) delete (c.conditionStartMs as Record<number, number>)[506];
                }
                aiCleanup = {
                    aiId: `ai:${c.id}`,
                    condition376Added,
                    removedPostCombat,
                    removed506,
                    conditionsAfter: [...c.conditions],
                };
            }
            battle.combatants.splice(0);
            battle.pairs.splice(0);
            this.battle = null;
            if (this.blocked && this.blocked.kind === 'combat') this.blocked = null;
            this.battleEntry = null;
        }
        steps.push({
            step: 'remove-battle', as3: 'src/Battle.as:77,200,322; src/Creature.as:1628', ok: true,
            detail: battle
                ? 'Battle.RemoveCreature/ProcessRemoveQueue/CloseBattle：移除玩家战斗者与配对，剩余 AI 执行 ExitBattle=0（376、移除 bRemovePostCombat/506、清空动作），清空战场与战斗阻断。'
                : '无战场：跳过 Battle.RemoveCreature/CloseBattle，仅保留世界状态清理。',
            state: { battleBefore, aiCleanup, battleAfter: { closed: true, combatants: [], pairCount: 0 } },
        });
        const conditionsBeforeEndTurn = [...host.conditions].filter(([, n]) => n > 0).map(([id]) => id).sort((a, b) => a - b);
        this.conditionQueue.clear();
        this.conditionQueueActive = true;
        try {
            this.playerEndTurn(0, this.weather, () => 0);
        } finally {
            this.conditionQueueActive = false;
        }
        const conditionQueue = [...this.conditionQueue.entries()]
            .filter(([, delta]) => delta !== 0)
            .map(([id, delta]) => ({ id, delta }))
            .sort((a, b) => a.id - b.id);
        this.conditionQueue.clear();
        const conditionsAfter = [...host.conditions].filter(([, n]) => n > 0).map(([id]) => id).sort((a, b) => a - b);
        const removedConditions = conditionsBeforeEndTurn.filter((id) => !conditionsAfter.includes(id));
        const fatalPreserved = value.fatalConditions.filter((id) => conditionsAfter.includes(id));
        if (fatalPreserved.length !== value.fatalConditions.length) {
            throw Error('玩家死亡清理移除了致命条件');
        }
        if (removedConditions.length > 0) {
            throw Error(`玩家死亡后条件队列应阻止直接移除: ${removedConditions.join(',')}`);
        }
        const killQueue = { deferred: !value.battleBefore.present, clearedAtEndTurn: true };
        const despawnQueue = false;
        steps.push({
            step: 'post-death-conditions', as3: 'src/Creature.as:1259,1142; src/Creature.as:1062', ok: true,
            detail: 'Player.KillCreature 置 m_bCondQueue=true：EndTurn(0) 期间的 143/饥饿/口渴/休息/流血等条件增删只进入 m_dictCondQueue；ProcessConditionQueue 在 Alive==false 时直接返回，队列保留但不应用；无战场时 Alive setter 的 m_bKillQueue 在 EndTurn 中清空并结算，致命条件保留。',
            state: { conditionQueueModeled: true, killQueueModeled: true, despawnQueue,
                conditionQueue, processReturnedEarly: true, appliedQueuedConditions: [],
                killQueue, conditionsBefore: conditionsBeforeEndTurn, conditionsAfter,
                removedConditions, fatalConditionsPreserved: fatalPreserved },
        });
        steps.push({
            step: 'update-player', as3: 'src/PlayState.as:1366', ok: true,
            detail: 'PlayState.UpdatePlayer：EndTurn(0, weather) → UpdatePlayerUI → CheckPlayerDeath；不推进日期/回合/AP。',
            state: { alive: host.alive, deathReason: host.deathReason, conditionsAfter,
                date: { ...host.date }, turns: this.turns, movesLeft: this.movesLeft },
        });
        steps.push({
            step: 'check-player-death', as3: 'src/PlayState.as:1373', ok: true,
            detail: 'CheckPlayerDeath：!Alive && !bFading 时置 bFading=true 并 FlxG.fade(..., EndGame)；端口立即进入 EndGame 结算。',
            state: { alive: host.alive, bFading: true, fadeCallback: 'EndGame' },
        });
        const nowMs = host.gameNowMs ? host.gameNowMs() : (() => {
            const d = host.date;
            return Date.UTC(d.year, d.month - 1, d.day, Math.floor(d.hour)) + (d.hour - Math.floor(d.hour)) * 3600000;
        })();
        const start = host.startDate ?? host.date;
        const startMs = Date.UTC(start.year, start.month - 1, start.day, Math.floor(start.hour))
            + (start.hour - Math.floor(start.hour)) * 3600000;
        const hoursSurvived = (nowMs - startMs) / 3600000;
        const displayGameOverConditions: number[] = [];
        let conditionsText = '';
        for (const [id, count] of host.conditions) {
            if (count <= 0) continue;
            const def = data.conditions.get(id);
            if (!def || !def.displayGameOver) continue;
            displayGameOverConditions.push(id);
            conditionsText += def.desc.replace(/<us>/gi, this.playerName) + '\n';
        }
        const logText = host.messages.map((m) => m.text + '\n').join('');
        const causeOfDeath = value.fatalDescriptionText + '\n\n最后行动:';
        const gameStats: PlayerGameStats = {
            hoursSurvived,
            morality: host.morale ?? 0,
            causeOfDeath,
            log: logText,
            conditions: conditionsText,
            encounterId: 0,
            playerName: this.playerName,
            fatalConditions: [...value.fatalConditions],
            fatalDescriptions: [...value.fatalDescriptions],
            fatalDescriptionText: value.fatalDescriptionText,
            displayGameOverConditions,
            playerImage: 'unresolved',
        };
        steps.push({
            step: 'end-game', as3: 'src/PlayState.as:1302', ok: true,
            detail: 'PlayState.EndGame：m_objGameStats 为空时创建 GameStats、调用 LogPlayerStats、清空并写入 FlxG.scores；!Alive 时收集致命条件描述、DeleteSave、MessageFloaty 并 switchState(GameOverState)。',
            state: { gameStatsCreated: true, scores: 1, fatalDescriptionText: value.fatalDescriptionText,
                fatalConditions: value.fatalConditions },
        });
        host.gameStats = gameStats;
        steps.push({
            step: 'log-stats', as3: 'src/PlayState.as:1340', ok: true,
            detail: 'PlayState.LogPlayerStats：记录存活小时、道德、displayGameOver 条件文本、死因与消息尾部；角色图像 GetCreatureImage 未渲染，记录 unresolved。',
            state: { hoursSurvived, morality: gameStats.morality, causeOfDeath,
                conditionsTextLength: conditionsText.length, logTextLength: logText.length,
                displayGameOverConditions, playerImage: gameStats.playerImage },
        });
        let saveResult: SaveDeleteResult = { key: 'nsSGv1', existed: value.saveExistedBefore, deleted: false };
        if (saveDeleteFault) {
            throw Error('删除存档失败（故障注入）');
        }
        if (host.deleteSaveGame) saveResult = host.deleteSaveGame();
        steps.push({
            step: 'delete-save', as3: 'src/PlayState.as:1329; src/DataHandler.as:3265', ok: true,
            detail: 'DataHandler.DeleteSave：仅当 nsSGv1 绑定数据存在 objSG 时 erase/destroy；存储错误抛出让事务完整回滚。',
            state: { ...saveResult, rawBeforePresent: value.saveRawBefore != null,
                existedBefore: value.saveExistedBefore },
        });
        const days = Math.floor(hoursSurvived / 24);
        const remainder = hoursSurvived % 24;
        let statsText = '生存时间: ';
        if (days > 0) statsText += days + ' 天, ';
        statsText += remainder.toFixed(2) + ' 小时.\n';
        statsText += gameStats.causeOfDeath;
        const clipboardText = statsText + '\n\n' + gameStats.log + '\n\n' + gameStats.conditions;
        const gameOver: PlayerGameOverState = {
            active: true,
            stats: gameStats,
            statsText,
            logText: gameStats.log,
            conditionsText: gameStats.conditions,
            clipboardText,
            floatyText: value.fatalDescriptionText,
            saveKey: saveResult.key,
            saveExisted: value.saveExistedBefore,
            saveDeleted: saveResult.deleted,
            battleClosed: true,
            playerAlive: false,
        };
        host.gameOver = gameOver;
        steps.push({
            step: 'game-over', as3: 'src/GameOverState.as:35', ok: true,
            detail: 'GameOverState.create：读取 FlxG.scores[0] 生成生存时间/死因、日志尾部、displayGameOver 条件文本与复制内容；PlayAgain 返回 MenuState，CopyClipboard 写入 stats+log+conditions。',
            state: { statsText, logTextLength: gameOver.logText.length,
                conditionsTextLength: gameOver.conditionsText.length, clipboardLength: clipboardText.length,
                saveDeleted: saveResult.deleted, battleClosed: true },
        });
        const settlement: BattlePlayerDeathSettlement = {
            playerName: this.playerName,
            deathState: {
                aliveBefore,
                alive: false,
                deathReason,
                fatalConditions: [...value.fatalConditions],
                fatalDescriptions: [...value.fatalDescriptions],
                fatalDescriptionText: value.fatalDescriptionText,
                blood: value.blood,
                bloodNonPositive: value.bloodNonPositive,
                conditionsBefore: [...value.conditionsBefore],
                conditionsAfter,
                removedFromBattle: value.battleBefore.present,
                removedFromHex: true,
                socketedTransferred: 0,
            },
            steps,
            battleBefore: { ...battleBefore, combatants: [...battleBefore.combatants],
                aiConditionsBefore: [...battleBefore.aiConditionsBefore] },
            battleAfter: { closed: true, combatants: [], pairCount: 0 },
            aiCleanup,
            postCombat: {
                conditionQueueModeled: true,
                killQueueModeled: true,
                despawnQueue,
                conditionQueue,
                processReturnedEarly: true,
                appliedQueuedConditions: [],
                killQueue,
                fatalConditionsPreserved: fatalPreserved,
                removedConditions,
            },
            gameStats,
            gameOver,
            save: {
                key: saveResult.key,
                rawBeforePresent: value.saveRawBefore != null,
                existedBefore: value.saveExistedBefore,
                deleted: saveResult.deleted,
            },
            messages: [{ text: value.fatalDescriptionText || `${this.playerName} 死亡。`, color: COLORS.bad }],
            rolls: [],
            rollsSupplied: [...rollsSupplied],
            draws: 0,
            rngCursor: 0,
        };
        steps.push({
            step: 'update-world', as3: 'src/PlayState.as:1302,1373; src/Battle.as:322', ok: true,
            detail: '世界状态更新：玩家死亡且 GameOver 激活，战场关闭、AI 保留在地图并完成 ExitBattle 清理；日期/回合/AP/玩家伤口与库存不变。',
            state: { alive: host.alive, gameOverActive: true, battlePresent: this.battle !== null,
                creatureCount: this.ai.creatures.length, saveDeleted: saveResult.deleted },
        });
        this.battleLastPlayerDeath = settlement;
        return settlement;
    }

    runCombatTransactionPlayerDeath(rolls: number[] = [],
        options: { fault?: 'apply-throw' | 'validate-fail' | 'save-delete-fail'; suppressRecord?: boolean } = {}): {
            record: CombatTransactionRecord; settlement: BattlePlayerDeathSettlement | null; rngCursor: number;
        } {
        type PlayerDeathValue = { pre: PlayerDeathPreflightData | null; settlement: BattlePlayerDeathSettlement | null };
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const coreBefore = this.combatCoreFingerprint();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        const txLogBefore = this.combatTransactions.length;
        const dateBefore = JSON.stringify(this.host.date);
        const turnsBefore = this.turns;
        const movesLeftBefore = this.movesLeft;
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const inventoryBefore = JSON.stringify(this.host.inv.snapshot());
        let saveRawBefore: string | null = null;
        let saveReadable = false;
        if (this.host.readSaveGameRaw) {
            try {
                saveRawBefore = this.host.readSaveGameRaw();
                saveReadable = true;
            } catch {
                saveReadable = false;
            }
        }
        const result = runCombatTransaction<PlayerDeathValue>({
            kind: 'battle-player-death', action: 'player-death', rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const pre = this.playerDeathPreflight();
                if (!pre.ok) return pre;
                return { ok: true, value: { pre: pre.value, settlement: null } };
            },
            apply: (value) => {
                if (!value.pre) throw Error('玩家死亡预检数据缺失');
                const settlement = this.applyPlayerDeathSettlement(value.pre, rolls, options.fault === 'save-delete-fail');
                value.settlement = settlement;
                if (options.fault === 'apply-throw') throw Error('玩家死亡结算 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '玩家死亡结算校验失败';
                const settlement = value.settlement;
                if (!settlement) return '玩家死亡未生成结算结果';
                if (JSON.stringify(this.battleLastPlayerDeath) !== JSON.stringify(settlement)) {
                    return 'battleLastPlayerDeath 未写入';
                }
                if (this.battle !== null) return '玩家死亡后战场未关闭';
                if (this.battleEntry !== null) return '玩家死亡后 battleEntry 未清除';
                if (this.blocked && this.blocked.kind === 'combat') return '玩家死亡后战斗阻断未清除';
                if (this.host.alive !== false) return '玩家死亡后 alive 仍为 true';
                if (!this.host.deathReason) return '玩家死亡后缺少 deathReason';
                if (!this.host.gameOver || !this.host.gameOver.active) return 'GameOver 状态未激活';
                if (JSON.stringify(this.host.gameStats) !== JSON.stringify(settlement.gameStats)) {
                    return 'GameStats 与结算记录不一致';
                }
                if (JSON.stringify(this.host.gameOver) !== JSON.stringify(settlement.gameOver)) {
                    return 'GameOver 快照与结算记录不一致';
                }
                const stepIds = settlement.steps.map((step) => step.step).join(',');
                if (stepIds !== 'alive-setter,player-killcreature,creature-killcreature,remove-battle,post-death-conditions,update-player,check-player-death,end-game,log-stats,delete-save,game-over,update-world') {
                    return '玩家死亡步骤顺序不符合 AS3';
                }
                if (this.combatTransactions.length !== txLogBefore) return '玩家死亡结算产生重复事务记录';
                if (settlement.draws !== 0 || settlement.rolls.length !== 0 ||
                    settlement.rngCursor !== 0 || (rng.snapshot ? rng.snapshot() : 0) !== 0) {
                    return '玩家死亡不应消耗随机数';
                }
                if (JSON.stringify(this.host.date) !== dateBefore) return '玩家死亡结算推进了日期';
                if (this.turns !== turnsBefore || this.movesLeft !== movesLeftBefore) {
                    return '玩家死亡结算推进了回合/AP';
                }
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore) {
                    return '玩家死亡结算修改了玩家伤口';
                }
                if (JSON.stringify(this.host.inv.snapshot()) !== inventoryBefore) {
                    return '玩家死亡结算修改了玩家库存';
                }
                const activeConditions = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).sort((a, b) => a - b);
                if (JSON.stringify(activeConditions) !== JSON.stringify(settlement.deathState.conditionsAfter)) {
                    return '玩家死亡后条件与结算记录不一致';
                }
                if (!settlement.postCombat.conditionQueueModeled || !settlement.postCombat.killQueueModeled)
                    return '玩家死亡条件队列/kill 队列未建模';
                if (settlement.postCombat.processReturnedEarly !== true)
                    return 'ProcessConditionQueue 在死亡后应直接返回';
                if (settlement.postCombat.appliedQueuedConditions.length > 0)
                    return '死亡后条件队列不得被应用';
                if (settlement.postCombat.removedConditions.length > 0)
                    return '死亡后条件队列应阻止直接移除条件';
                if (JSON.stringify(settlement.deathState.conditionsAfter) !==
                    JSON.stringify(settlement.deathState.conditionsBefore)) {
                    return '死亡后条件应与死亡前完全一致（队列不应用）';
                }
                if (settlement.postCombat.conditionQueue.some((q) => q.delta === 0))
                    return '死亡条件队列包含零增量记录';
                for (const cid of settlement.deathState.fatalConditions) {
                    if (!this.hasCondition(cid)) return `玩家死亡后致命条件 ${cid} 被移除`;
                }
                if (settlement.deathState.alive !== false || !settlement.deathState.removedFromHex) {
                    return '玩家死亡状态标记不完整';
                }
                if (settlement.battleBefore.present) {
                    if (settlement.battleAfter.combatants.length !== 0 || settlement.battleAfter.pairCount !== 0) {
                        return '玩家死亡后战场仍残留战斗者或配对';
                    }
                    if (!settlement.aiCleanup) return '玩家死亡后缺少 AI 清理记录';
                    const c = this.ai.creatures.find((v) => `ai:${v.id}` === settlement.aiCleanup!.aiId);
                    if (!c) return '玩家死亡后 AI 从地图消失';
                    if (!c.conditions.includes(376)) return '玩家死亡后 AI 缺少条件 376';
                    if (c.conditions.includes(506)) return '玩家死亡后 AI 未移除 506';
                    for (const cid of settlement.aiCleanup.removedPostCombat) {
                        if (c.conditions.includes(cid)) return `玩家死亡后 AI 仍保留战后移除条件 ${cid}`;
                    }
                    if (JSON.stringify(c.conditions) !== JSON.stringify(settlement.aiCleanup.conditionsAfter)) {
                        return '玩家死亡后 AI 条件快照不一致';
                    }
                } else if (settlement.aiCleanup !== null) {
                    return '无战场时不应有 AI 清理记录';
                }
                if (settlement.gameStats.hoursSurvived !== settlement.gameStats.hoursSurvived ||
                    !Number.isFinite(settlement.gameStats.hoursSurvived)) {
                    return '存活小时无效';
                }
                if (settlement.gameStats.conditions !== settlement.gameOver.conditionsText ||
                    settlement.gameStats.log !== settlement.gameOver.logText) {
                    return 'GameOver 文本与 GameStats 不一致';
                }
                const expectedClipboard = settlement.gameOver.statsText + '\n\n' +
                    settlement.gameOver.logText + '\n\n' + settlement.gameOver.conditionsText;
                if (settlement.gameOver.clipboardText !== expectedClipboard) {
                    return 'GameOver 复制文本不一致';
                }
                if (settlement.gameStats.fatalDescriptionText &&
                    !settlement.gameStats.causeOfDeath.includes(settlement.gameStats.fatalDescriptionText)) {
                    return 'GameOver 死因未包含致命条件描述';
                }
                if (settlement.save.deleted) {
                    const rawAfter = this.host.readSaveGameRaw ? this.host.readSaveGameRaw() : null;
                    if (rawAfter != null) return '玩家死亡后存档未删除';
                } else if (saveReadable && settlement.save.rawBeforePresent) {
                    const rawAfter = this.host.readSaveGameRaw ? this.host.readSaveGameRaw() : null;
                    if (rawAfter !== saveRawBefore) return '玩家死亡未删除存档却修改了存档内容';
                }
                if (this.saveHasObjSg(saveRawBefore) && !settlement.save.deleted) {
                    return '存在可删除存档但玩家死亡未执行 DeleteSave';
                }
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
                if (saveReadable && this.host.restoreSaveGameRaw) {
                    this.host.restoreSaveGameRaw(saveRawBefore);
                }
            },
            detail: (value) => ({
                settlement: value?.settlement ?? null,
                battleClosed: this.battle === null,
                gameOverActive: !!this.host.gameOver?.active,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交阶段二十七玩家死亡与 GameOver 闭环：Alive setter→Player/Creature.KillCreature→Battle 移除/关闭→EndTurn(0) 条件清理→UpdatePlayer/CheckPlayerDeath→EndGame/LogPlayerStats→DeleteSave→GameOverState；不消耗随机数，任一步失败完整回滚世界与存档',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        if (result.record.status === 'committed' && result.value?.settlement) {
            for (const msg of result.value.settlement.messages)
                this.emit(msg.text, msg.color ?? COLORS.default);
        }
        return {
            record: result.record,
            settlement: result.record.status === 'committed' ? result.value?.settlement ?? null : null,
            rngCursor: result.rngCursor,
        };
    }

    runCombatTransactionDeathAudit(fault?: 'validate-fail'): {
        record: CombatTransactionRecord; audit: CombatDeathAudit | null;
    } {
        const rng = makeArrayRng([]);
        const snapshot = this.captureCombatWorldSnapshot();
        const battleBefore = JSON.stringify(this.battle);
        const coreBefore = this.combatCoreFingerprint();
        const result = runCombatTransaction<{ audit: CombatDeathAudit }>({
            kind: 'battle-death-audit', action: 'death-audit', rng,
            capture: () => this.combatCoreFingerprint(),
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能审计战斗死亡' };
                const data = this.host.data;
                const pair = battle.pairs.find((p) => p.us === 'player');
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!pair || !them) return { ok: false, reason: '玩家战场配对或目标不存在' };
                const c = this.ai.creatures.find((v) => `ai:${v.id}` === pair.them);
                if (!c) return { ok: false, reason: '目标不是真实同格 AI 生物' };
                const playerConditions = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).sort((a, b) => a - b);
                const playerFatal = playerConditions.filter((id) => data.conditions.get(id)?.fatal);
                const playerAlive = this.host.alive !== false;
                const playerBlood = this.host.vitals.blood;
                const playerBloodBad = !(playerBlood > 0);
                const playerTriggers: string[] = [];
                if (!playerAlive) playerTriggers.push('alive-flag-false');
                for (const id of playerFatal) playerTriggers.push(`fatal-condition:${id}`);
                if (playerBloodBad) playerTriggers.push('blood-nonpositive');
                const playerWounds = this.host.wounds.snapshot().filter((w) => !w.healed).length;
                const aiConditions = [...c.conditions];
                const aiFatal = aiConditions.filter((id) => data.conditions.get(id)?.fatal);
                const aiBlood = c.vitals.blood;
                const aiBloodBad = !(aiBlood > 0);
                const aiTriggers: string[] = [];
                for (const id of aiFatal) aiTriggers.push(`fatal-condition:${id}`);
                if (aiBloodBad) aiTriggers.push('blood-nonpositive');
                const aiWounds = isAIWoundState(c.wounds)
                    ? c.wounds.slots.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0 ||
                        s.infection > 0 || s.pain > 0).length
                    : 0;
                const template = data.creatures.templates.get(c.templateId) ?? null;
                const corpseId = template?.corpseId ?? null;
                const corpseTreasure = corpseId == null ? undefined : data.treasures.get(String(corpseId));
                const corpseTreasureEntries = corpseTreasure
                    ? corpseTreasure.groups.reduce((n, group) => n + group.length, 0) : 0;
                const corpseTreasureIds = corpseTreasure
                    ? [...new Set(corpseTreasure.groups.flatMap((group) => group.map((entry) => entry.id)))].sort()
                    : [];
                const battleTile = battle.tile;
                const groundItems = this.host.groundFor(battleTile.x, battleTile.y);
                const groundItemIds = groundItems.map((item) => item.defId);
                const groundUids = groundItems.map((item) => item.uid);
                const campUids = [...(this.host.inv.tileCamps.get(this.currentHex.index) ?? [])];
                const camps = campUids.map((uid) => {
                    const camp = this.host.inv.items.get(uid);
                    return { uid, defId: camp?.defId ?? '', contents: camp?.contents.length ?? 0 };
                });
                const campContentsCount = camps.reduce((n, camp) => n + camp.contents, 0);
                const campItemsMax = this.currentHex.type.campItems ?? 0;
                const stateSnapshot: CombatDeathStateSnapshot = {
                    battle: {
                        present: true,
                        tile: { x: battleTile.x, y: battleTile.y, code: battleTile.code },
                        combatantIds: battle.combatants.map((actor) => actor.id),
                        pairCount: battle.pairs.length,
                        roundsResolved: battle.roundsResolved,
                    },
                    player: {
                        aliveFlag: playerAlive, blood: playerBlood, conditions: playerConditions,
                        fatalConditions: playerFatal, woundSlots: playerWounds,
                        inventoryItemCount: this.host.inv.items.size,
                        wouldDie: playerTriggers.length > 0, triggers: playerTriggers,
                    },
                    ai: {
                        id: pair.them, creatureId: c.id, templateId: c.templateId, faction: c.faction,
                        blood: aiBlood, conditions: aiConditions, fatalConditions: aiFatal,
                        woundSlots: aiWounds, asleep: c.asleep, corpseId,
                        corpseTreasureTableExists: !!corpseTreasure,
                        corpseTreasureGroups: corpseTreasure?.groups.length ?? 0,
                        corpseTreasureEntries,
                        wouldDie: aiTriggers.length > 0, triggers: aiTriggers,
                    },
                    groundAndCamps: {
                        tileIndex: this.currentHex.index,
                        groundItemCount: groundItems.length, groundItemIds, groundUids,
                        campCount: campUids.length, campItemsMax, campItemCount: camps.length,
                        campContentsCount, camps,
                    },
                    guards: {
                        deathSettlementEnabled: false,
                        playerFatalTransactionsRefuse: true,
                        aiFatalTransactionsRefuse: true,
                        bloodNonPositiveTransactionsRefuse: true,
                    },
                };
                const playerSteps = [
                    'Player.KillCreature -> Creature.KillCreature (m_bAlive=false, RemoveCreature from battle/hex)',
                    'Creature.KillCreature drops own ground/camp socketed items to remaining occupant',
                    'PlayState.UpdatePlayer -> CheckPlayerDeath -> EndGame -> GameOverState',
                    'LogPlayerStats / DeleteSave / fatal condition descriptions / post-death condition cleanup',
                ];
                const aiSteps = [
                    'AICreature.KillCreature -> Creature.KillCreature (m_bAlive=false, RemoveCreature from battle/hex)',
                    'AICreature.GetTreasure(m_nCorpseID).GenerateTreasure corpse loot generation',
                    'DropItem / LootHex / DepositLoot / remaining occupant transfer / ground overflow',
                    'Battle.ProcessRemoveQueue -> CloseBattle and post-death condition cleanup',
                ];
                const playerDetailedSteps: CombatDeathStepAudit[] = [
                    {
                        id: 'player-alive-setter', as3: 'src/Creature.as:2279', method: 'Creature.Alive setter',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: 'Alive=false：战场存在时立即调用 KillCreature("","","")，否则置 m_bKillQueue=true；端口尚无 Alive setter/KillQueue 模型。',
                        state: { aliveFlag: playerAlive, battlePresent: true },
                    },
                    {
                        id: 'player-killcreature', as3: 'src/Player.as:147', method: 'Player.KillCreature',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '置 m_bCondQueue=true，调用 Creature.KillCreature，再调用 PlayState.UpdatePlayer；端口无 m_bCondQueue 与 UpdatePlayer 死亡链。',
                        state: { aliveFlag: playerAlive, fatalConditions: playerFatal },
                    },
                    {
                        id: 'player-creature-killcreature', as3: 'src/Creature.as:761', method: 'Creature.KillCreature',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: 'm_bAlive=false、m_bKillQueue=false、visible=false；从 Battle 与 hex 移除，并把自身 ground/camp socketed 物品转给剩余 occupant[0]。',
                        state: { aliveFlag: playerAlive, woundSlots: playerWounds, conditions: playerConditions },
                    },
                    {
                        id: 'player-check-death', as3: 'src/PlayState.as:1373', method: 'CheckPlayerDeath',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '!Alive && !bFading 时置 bFading=true 并 FlxG.fade(..., EndGame)；端口无 bFading/淡出回调。',
                        state: { aliveFlag: playerAlive, wouldDie: playerTriggers.length > 0, triggers: playerTriggers },
                    },
                    {
                        id: 'player-end-game', as3: 'src/PlayState.as:1302', method: 'PlayState.EndGame',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: 'm_objGameStats 非空即返回；创建 GameStats、调用 LogPlayerStats、写 FlxG.scores；!Alive 时收集 fatal 条件描述、DeleteSave 并 switchState(GameOverState)。',
                        state: { aliveFlag: playerAlive, fatalConditions: playerFatal },
                    },
                    {
                        id: 'player-log-stats', as3: 'src/PlayState.as:1340', method: 'PlayState.LogPlayerStats',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '记录存活小时、道德值、角色图、displayGameOver 条件文本、死因与消息尾部；端口无 GameStats 模型。',
                        state: { conditionCount: playerConditions.length, fatalConditions: playerFatal },
                    },
                    {
                        id: 'player-delete-save', as3: 'src/PlayState.as:1329; src/DataHandler.as:3265', method: 'DataHandler.DeleteSave',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '死亡 GameOver 前删除存档；端口无存档删除接口，且存档写入需在后续阶段一起做事务保护。',
                        state: { aliveFlag: playerAlive, fatalConditions: playerFatal },
                    },
                    {
                        id: 'player-game-over-state', as3: 'src/GameOverState.as:35', method: 'GameOverState.create',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '读取 FlxG.scores[0] 渲染生存时间、死因、日志、条件与重开按钮；端口无 GameOverState 与 FlxG.scores。',
                        state: { fatalConditions: playerFatal, wouldDie: playerTriggers.length > 0 },
                    },
                    {
                        id: 'player-post-death-conditions', as3: 'src/Creature.as:1259', method: 'Creature.ProcessConditionQueue / EndTurn post-death condition cleanup',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'post-death-condition-cleanup-unresolved', rollback: 'full-world-snapshot',
                        detail: 'ProcessConditionQueue 在 Alive==false 时直接返回；Player.KillCreature 设置的 m_bCondQueue 与 EndTurn 的 m_bKillQueue/m_bDespawnQueue 端口均未建模。',
                        state: { conditions: playerConditions, fatalConditions: playerFatal, conditionQueueModeled: false, killQueueModeled: false },
                    },
                ];
                const aiDetailedSteps: CombatDeathStepAudit[] = [
                    {
                        id: 'ai-alive-setter', as3: 'src/Creature.as:2279', method: 'Creature.Alive setter',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'ai-killcreature-corpse-loot-unresolved', rollback: 'full-world-snapshot',
                        detail: 'Alive=false：战场存在时立即调用 KillCreature("","","")，否则置 m_bKillQueue=true；端口尚无 AI Alive setter/KillQueue 模型。',
                        state: { aiId: pair.them, battlePresent: true },
                    },
                    {
                        id: 'ai-killcreature', as3: 'src/AICreature.as:1498', method: 'AICreature.KillCreature',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'ai-killcreature-corpse-loot-unresolved', rollback: 'full-world-snapshot',
                        detail: '调用 Creature.KillCreature，随后 GetItems(true,true,false,true)，并拼接 GetTreasure(m_nCorpseID).GenerateTreasure()；逐个 DropItem，返回残留时 CalculateValue。',
                        state: { aiId: pair.them, blood: aiBlood, fatalConditions: aiFatal, triggers: aiTriggers },
                    },
                    {
                        id: 'ai-creature-killcreature', as3: 'src/Creature.as:761', method: 'Creature.KillCreature',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'ai-killcreature-corpse-loot-unresolved', rollback: 'full-world-snapshot',
                        detail: 'm_bAlive=false、m_bKillQueue=false、visible=false；Battle.RemoveCreature 与 hex.RemoveCreature，再转交自身 ground/camp socketed 物品。',
                        state: { aiId: pair.them, woundSlots: aiWounds, conditions: aiConditions },
                    },
                    {
                        id: 'ai-corpse-treasure', as3: 'src/AICreature.as:1503; src/DataHandler.as:2767; src/TreasureGroup.as:28', method: 'GetTreasure(nCorpseID).GenerateTreasure',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '按 m_nCorpseID 生成尸体战利品并拼接 AI 携带物；GenerateTreasure 每个 group 消耗随机数选择条目与数量，端口未接入死亡事务 RNG。',
                        state: { corpseId, corpseTreasureTableExists: !!corpseTreasure, corpseTreasureGroups: corpseTreasure?.groups.length ?? 0, corpseTreasureEntries, corpseTreasureIds },
                    },
                    {
                        id: 'ai-drop-item', as3: 'src/Creature.as:1937; src/GUIInventory.as:2031', method: 'Creature.DropItem -> GUIInventory.AddItemToCapBox',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '先 UnSocketItem/RemoveItem，再依次尝试放入地面 GroundObject 与每个 m_vCampItems；全部放不下时返回剩余物品。',
                        state: { groundItemCount: groundItems.length, campCount: campUids.length, campItemsMax, campContentsCount },
                    },
                    {
                        id: 'ai-ground-camp-socketed-transfer', as3: 'src/Creature.as:784', method: 'Creature.KillCreature ground/camp socketed transfer',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'ai-killcreature-corpse-loot-unresolved', rollback: 'full-world-snapshot',
                        detail: '当死亡者 GroundObject 与玩家当前 GroundObject 不同，转交 grpGroundSlot；grpCampSlot 也转交剩余 occupant[0]，剩余物品留在原地。',
                        state: { groundItemIds, camps, campContentsCount },
                    },
                    {
                        id: 'ai-process-remove-queue', as3: 'src/Battle.as:77,200', method: 'Battle.RemoveCreature / ProcessRemoveQueue',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: 'RemoveCreature 进入 vRemoveCreatures；ProcessRemoveQueue 双向删除 CombatPair、splice 战斗者、扣减 faction 计数并清空队列。',
                        state: { combatantIds: battle.combatants.map((actor) => actor.id), pairCount: battle.pairs.length },
                    },
                    {
                        id: 'ai-close-battle', as3: 'src/Battle.as:322', method: 'Battle.CloseBattle',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: 'ProcessRemoveQueue 后若 vCombatants.length <= 1，剩余战斗者 ExitBattle=0，并将 tilHex.m_objBattle=null。',
                        state: { combatantIds: battle.combatants.map((actor) => actor.id), pairCount: battle.pairs.length, roundsResolved: battle.roundsResolved },
                    },
                    {
                        id: 'ai-post-death-conditions', as3: 'src/Creature.as:1259,1142,1223', method: 'Creature.ProcessConditionQueue / EndTurn post-death cleanup',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'post-death-condition-cleanup-unresolved', rollback: 'full-world-snapshot',
                        detail: '死亡后条件队列不再应用；EndTurn 处理 m_bKillQueue/m_bDespawnQueue；端口无 AI 条件队列、死亡队列与战后条件清理模型。',
                        state: { conditions: aiConditions, fatalConditions: aiFatal, conditionQueueModeled: false, killQueueModeled: false },
                    },
                ];
                const corpseLootDetailedSteps: CombatDeathStepAudit[] = [
                    {
                        id: 'corpse-id', as3: 'src/AICreature.as:15,47,1503; src/DataHandler.as:1631', method: 'AICreature.m_nCorpseID',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '从 creatures.xml 的 nCorpseID 取得尸体 treasure 表 ID；端口已解析 template.corpseId，但尚未将其接入死亡掉落事务。',
                        state: { templateId: c.templateId, corpseId, corpseTreasureTableExists: !!corpseTreasure, corpseTreasureIds },
                    },
                    {
                        id: 'corpse-treasure-generate', as3: 'src/AICreature.as:1503; src/DataHandler.as:2767; src/TreasureGroup.as:28', method: 'DataHandler.GetTreasure(nCorpseID).GenerateTreasure',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: 'GenerateTreasure 对每个逗号 group 逐次 Math.random 选择条目并按随机数取数量，可递归嵌套 treasure；当前只读审计只读表结构，不消耗随机数。',
                        state: { corpseId, corpseTreasureGroups: corpseTreasure?.groups.length ?? 0, corpseTreasureEntries, corpseTreasureIds },
                    },
                    {
                        id: 'corpse-ai-items', as3: 'src/AICreature.as:1502', method: 'Creature.GetItems(true,true,false,true)',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '收集 AI 身上非容器递归的物品（含伤口槽位），与尸体战利品合并；端口 AI 装备模型尚未接入死亡物品收集。',
                        state: { aiId: pair.them, inventoryItemCount: this.host.inv.items.size },
                    },
                    {
                        id: 'corpse-drop-item', as3: 'src/Creature.as:1937; src/GUIInventory.as:2031', method: 'Creature.DropItem',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '物品先脱离原槽位/容器，再调用 AddItemToCapBox 依次尝试 ground 与 camp；任何失败都需整体回滚，不能留下半组掉落。',
                        state: { groundItemCount: groundItems.length, campCount: campUids.length, campItemsMax, campItemCount: camps.length, campContentsCount },
                    },
                    {
                        id: 'corpse-ground-camp-socketed-transfer', as3: 'src/Creature.as:784', method: 'Creature.KillCreature ground/camp socketed transfer',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: '死亡者自己的 ground/camp 已 socket 物品转交给剩余 occupant[0]，随后才进行 corpse treasure 与随身物品 DropItem；端口无该转交事务。',
                        state: { groundUids, camps, campContentsCount },
                    },
                    {
                        id: 'corpse-loot-hex', as3: 'src/AICreature.as:1285', method: 'AICreature.LootHex',
                        requiredForMinimalDeath: false, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: 'LootHex 按 monetaryValue、可见度/光照与负重从 ground/camp 捡拾；不是 KillCreature 直接调用，但与掉落共享 ground/camp/容量规则，必须先审计。',
                        state: { groundItemCount: groundItems.length, campCount: campUids.length, campItemsMax, campContentsCount },
                    },
                    {
                        id: 'corpse-deposit-loot', as3: 'src/AICreature.as:1262', method: 'AICreature.DepositLoot',
                        requiredForMinimalDeath: false, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: 'DepositLoot 把 20/21/22 槽位中非 CurrentAttackMode 的物品 DropItem 到 ground/camp；与尸体掉落共享容量与回滚边界。',
                        state: { groundItemCount: groundItems.length, campCount: campUids.length, campItemsMax, campContentsCount },
                    },
                    {
                        id: 'corpse-capacity-overflow', as3: 'src/GUIInventory.as:2031; src/AICreature.as:1505', method: 'AddItemToCapBox ground/camp overflow',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'corpse-treasure-drop-unresolved', rollback: 'full-world-snapshot',
                        detail: 'ground 满后依次尝试每个 camp；全部容量耗尽时 DropItem 返回剩余物，KillCreature 只调用 CalculateValue 而不回滚，因此阶段二十六必须显式定义失败回滚。',
                        state: { groundItemCount: groundItems.length, groundItemIds, campCount: campUids.length, campItemsMax, campContentsCount },
                    },
                ];
                const battleCloseDetailedSteps: CombatDeathStepAudit[] = [
                    {
                        id: 'battle-remove-creature', as3: 'src/Battle.as:77', method: 'Battle.RemoveCreature',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: '仅当目标是当前 combatant 且未在移除队列时加入 vRemoveCreatures；端口 BattleState 尚无 vRemoveCreatures 队列。',
                        state: { combatantIds: battle.combatants.map((actor) => actor.id), pairCount: battle.pairs.length, removeQueueModeled: false },
                    },
                    {
                        id: 'battle-process-remove-queue', as3: 'src/Battle.as:200', method: 'Battle.ProcessRemoveQueue',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: '遍历 vRemoveCreatures：删除双方 m_dictCombatPairs、splice vCombatants、扣减 m_dictFactions 并删除归零阵营，最后清空移除队列。',
                        state: { combatantIds: battle.combatants.map((actor) => actor.id), pairCount: battle.pairs.length, removeQueueModeled: false },
                    },
                    {
                        id: 'battle-close-battle', as3: 'src/Battle.as:322', method: 'Battle.CloseBattle',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: '当 vCombatants.length <= 1 时，对剩余战斗者设置 ExitBattle=0，并将 tilHex.m_objBattle=null；端口只有非致死 ExitBattle 路径，无死亡关闭路径。',
                        state: { combatantIds: battle.combatants.map((actor) => actor.id), pairCount: battle.pairs.length, closeBattleModeled: false },
                    },
                    {
                        id: 'battle-pair-cleanup', as3: 'src/CombatPair.as:482; src/Battle.as:200', method: 'CombatPair removal / condition 137 cleanup',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'battle-remove-queue-close-unresolved', rollback: 'full-world-snapshot',
                        detail: '移除配对时删除双向 m_dictCombatPairs；跨阵营距离归零的 137 条件清理属于配对清理语义，死亡关闭时不能留下悬空配对。',
                        state: { pairCount: battle.pairs.length, combatantCount: battle.combatants.length },
                    },
                    {
                        id: 'battle-post-death-conditions', as3: 'src/Creature.as:1259; src/Creature.as:1142', method: 'Post-death condition cleanup',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'post-death-condition-cleanup-unresolved', rollback: 'full-world-snapshot',
                        detail: '死亡后条件队列/条件移除必须与战斗关闭原子提交；ProcessConditionQueue 对 Alive==false 直接返回，端口尚未建模条件队列。',
                        state: { playerConditions, aiConditions, conditionQueueModeled: false, killQueueModeled: false },
                    },
                    {
                        id: 'battle-world-update', as3: 'src/PlayState.as:1366,1373', method: 'PlayState.UpdatePlayer -> CheckPlayerDeath',
                        requiredForMinimalDeath: true, implemented: false, status: 'unresolved',
                        blocker: 'player-killcreature-endgame-unresolved', rollback: 'full-world-snapshot',
                        detail: '战斗关闭后 PlayState.UpdatePlayer 调用 EndTurn(0)、UpdatePlayerUI 与 CheckPlayerDeath；世界地图/战斗阻断/玩家死亡状态需在同一事务中更新。',
                        state: { battlePresent: true, playerAlive, playerWouldDie: playerTriggers.length > 0, aiWouldDie: aiTriggers.length > 0 },
                    },
                ];
                const unresolvedFor = (steps: CombatDeathStepAudit[], blocker: string) =>
                    steps.filter((step) => step.blocker === blocker &&
                        step.requiredForMinimalDeath && !step.implemented).length;
                const playerUnresolved = unresolvedFor(playerDetailedSteps, 'player-killcreature-endgame-unresolved');
                const aiUnresolved = unresolvedFor(aiDetailedSteps, 'ai-killcreature-corpse-loot-unresolved');
                const corpseLootUnresolved = unresolvedFor(corpseLootDetailedSteps, 'corpse-treasure-drop-unresolved');
                const battleCloseUnresolved = unresolvedFor(battleCloseDetailedSteps, 'battle-remove-queue-close-unresolved');
                const postDeathUnresolved = unresolvedFor(
                    [...playerDetailedSteps, ...aiDetailedSteps, ...battleCloseDetailedSteps],
                    'post-death-condition-cleanup-unresolved');
                const blockerSnapshots: CombatDeathBlockerSnapshot[] = [
                    {
                        id: 'death-settlement-disabled', active: true, status: 'disabled',
                        detail: 'death audit 事务本身保持只读、不执行死亡结算；真实死亡入口为 runCombatTransactionAIDeath / runCombatTransactionPlayerDeath（由 combat-r7-death-queue 等测试证明）。',
                        snapshot: { deathSettlementEnabled: false, settlementBlocked: true, readOnly: true },
                    },
                    {
                        id: 'player-killcreature-endgame-unresolved', active: playerUnresolved > 0,
                        status: playerUnresolved > 0 ? 'unresolved' : 'resolved',
                        detail: '历史只读审计未执行 Player.KillCreature/CheckPlayerDeath/EndGame/GameOverState；真实事务 runCombatTransactionPlayerDeath 已实现死亡队列、GameOver 与存档删除，审计步骤保留只读标记。',
                        snapshot: {
                            playerWouldDie: playerTriggers.length > 0, aliveFlag: playerAlive,
                            fatalConditions: playerFatal, triggers: playerTriggers,
                            unresolvedStepCount: playerUnresolved,
                        },
                    },
                    {
                        id: 'ai-killcreature-corpse-loot-unresolved', active: aiUnresolved > 0,
                        status: aiUnresolved > 0 ? 'unresolved' : 'resolved',
                        detail: '历史只读审计未执行 AICreature.KillCreature/GetItems/RemoveCreature；真实事务 runCombatTransactionAIDeath 已实现死亡移除、尸体 treasure 与 DropItem 地面/营地放置；LootHex/DepositLoot 等 AI 搜刮仍未实现。',
                        snapshot: {
                            aiId: pair.them, aiWouldDie: aiTriggers.length > 0,
                            fatalConditions: aiFatal, triggers: aiTriggers,
                            corpseId, corpseTreasureTableExists: !!corpseTreasure,
                            unresolvedStepCount: aiUnresolved,
                        },
                    },
                    {
                        id: 'corpse-treasure-drop-unresolved', active: corpseLootUnresolved > 0,
                        status: corpseLootUnresolved > 0 ? 'unresolved' : 'resolved',
                        detail: '历史只读审计未生成 nCorpseID treasure 或执行 DropItem；真实事务已实现 ground→camp 容量与失败回滚；LootHex/DepositLoot 仍未实现。',
                        snapshot: {
                            corpseId, corpseTreasureTableExists: !!corpseTreasure,
                            corpseTreasureGroups: corpseTreasure?.groups.length ?? 0,
                            corpseTreasureEntries, corpseTreasureIds,
                            groundItemCount: groundItems.length, groundItemIds,
                            campCount: campUids.length, campItemsMax,
                            campItemCount: camps.length, campContentsCount,
                            unresolvedStepCount: corpseLootUnresolved,
                        },
                    },
                    {
                        id: 'post-death-condition-cleanup-unresolved', active: postDeathUnresolved > 0,
                        status: postDeathUnresolved > 0 ? 'unresolved' : 'resolved',
                        detail: '历史只读审计未建模条件队列/kill/despawn 队列；真实玩家死亡已实现 conditionQueue/killQueue（ProcessConditionQueue 提前返回），despawn 队列仍未实现。',
                        snapshot: {
                            playerConditions, aiConditions,
                            conditionQueueModeled: false, killQueueModeled: false,
                            despawnQueueModeled: false, unresolvedStepCount: postDeathUnresolved,
                        },
                    },
                    {
                        id: 'battle-remove-queue-close-unresolved', active: battleCloseUnresolved > 0,
                        status: battleCloseUnresolved > 0 ? 'unresolved' : 'resolved',
                        detail: '历史只读审计未建模 Battle.ProcessRemoveQueue/CloseBattle；真实 AI/玩家死亡事务已实现移除配对、关闭战场、376 与战后条件清理，审计步骤保留只读标记。',
                        snapshot: {
                            battlePresent: true, combatantIds: battle.combatants.map((actor) => actor.id),
                            pairCount: battle.pairs.length, roundsResolved: battle.roundsResolved,
                            removeQueueModeled: false, closeBattleModeled: false,
                            unresolvedStepCount: battleCloseUnresolved,
                        },
                    },
                ];
                const audit: CombatDeathAudit = {
                    battlePresent: true, pairActorId: 'player', targetId: pair.them,
                    player: {
                        subject: 'player', id: 'player', creatureId: null, templateId: null,
                        aliveFlag: playerAlive, conditions: playerConditions,
                        fatalConditions: playerFatal,
                        fatalConditionNames: playerFatal.map((id) => data.conditions.get(id)?.name ?? `#${id}`),
                        blood: playerBlood, bloodNonPositive: playerBloodBad,
                        woundSlots: playerWounds, wouldDie: playerTriggers.length > 0,
                        triggers: playerTriggers, settlementBlocked: true,
                        unresolvedSteps: playerSteps,
                    },
                    ai: {
                        subject: 'ai', id: pair.them, creatureId: c.id, templateId: c.templateId,
                        aliveFlag: null, conditions: aiConditions,
                        fatalConditions: aiFatal,
                        fatalConditionNames: aiFatal.map((id) => data.conditions.get(id)?.name ?? `#${id}`),
                        blood: aiBlood, bloodNonPositive: aiBloodBad,
                        woundSlots: aiWounds, wouldDie: aiTriggers.length > 0,
                        triggers: aiTriggers, settlementBlocked: true,
                        unresolvedSteps: aiSteps,
                    },
                    settlementBlocked: true, deathSettlementEnabled: false,
                    blockers: [
                        'death-settlement-disabled',
                        'player-killcreature-endgame-unresolved',
                        'ai-killcreature-corpse-loot-unresolved',
                        'corpse-treasure-drop-unresolved',
                        'post-death-condition-cleanup-unresolved',
                        'battle-remove-queue-close-unresolved',
                    ],
                    existingGuards: {
                        playerFatalTransactionsRefuse: true,
                        aiFatalTransactionsRefuse: true,
                        bloodNonPositiveTransactionsRefuse: true,
                    },
                    auditVersion: 2,
                    steps: {
                        player: playerDetailedSteps,
                        ai: aiDetailedSteps,
                        corpseLoot: corpseLootDetailedSteps,
                        battleClose: battleCloseDetailedSteps,
                    },
                    stateSnapshot,
                    blockerSnapshots,
                    readOnly: true,
                };
                return { ok: true, value: { audit } };
            },
            validate: (value) => {
                if (fault === 'validate-fail') return '死亡审计校验失败（故障注入）';
                const audit = value.audit;
                if (audit.player.wouldDie !== (audit.player.triggers.length > 0))
                    return '玩家死亡触发记录不一致';
                if (audit.ai.wouldDie !== (audit.ai.triggers.length > 0))
                    return 'AI 死亡触发记录不一致';
                if (!audit.settlementBlocked || audit.deathSettlementEnabled)
                    return '死亡审计不得启用死亡结算';
                if (!audit.blockers.includes('death-settlement-disabled'))
                    return '缺少死亡结算禁用阻断';
                if (audit.auditVersion !== 2)
                    return '死亡审计版本不正确';
                const groups = [audit.steps.player, audit.steps.ai, audit.steps.corpseLoot, audit.steps.battleClose];
                if (groups.some((steps) => steps.length === 0 ||
                    steps.some((step) => step.implemented || step.status !== 'unresolved')))
                    return '死亡审计步骤必须全部保持未实现/未解决';
                if (audit.blockerSnapshots.length !== audit.blockers.length ||
                    audit.blockers.some((id) => !audit.blockerSnapshots.some((snap) => snap.id === id && snap.active)))
                    return '死亡阻断快照与 blockers 不一致';
                if (audit.stateSnapshot.player.wouldDie !== audit.player.wouldDie ||
                    audit.stateSnapshot.ai.wouldDie !== audit.ai.wouldDie)
                    return '死亡状态快照与主体审计不一致';
                if (JSON.stringify(audit.stateSnapshot.player.conditions) !== JSON.stringify(audit.player.conditions) ||
                    JSON.stringify(audit.stateSnapshot.ai.conditions) !== JSON.stringify(audit.ai.conditions))
                    return '死亡状态快照条件与主体审计不一致';
                if (JSON.stringify(this.battle) !== battleBefore)
                    return '只读死亡审计改变了战场';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                audit: value?.audit ?? null,
                battleUnchanged: JSON.stringify(this.battle) === battleBefore,
                stateUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            readOnlyReason: '只读战斗死亡预审计：逐字段输出玩家/AI 死亡步骤、尸体掉落步骤、Battle 关闭步骤、状态快照与 blocker 状态，不执行死亡、掉落、尸体、战利品或游戏结束',
        });
        this.recordCombatTransaction(result.record);
        if (result.value?.audit) this.battleLastDeathAudit = result.value.audit;
        return { record: result.record, audit: result.value?.audit ?? null };
    }

    runCombatTransactionAttackCheck(actor: 'player' | number, moveId: string, rolls: number[] = [],
        fault?: 'apply-throw' | 'validate-fail'): {
        record: CombatTransactionRecord; check: BattleLastCheck | null;
    } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const coreBefore = this.combatCoreFingerprint();
        const battleBefore = JSON.stringify(this.battle);
        const result = runCombatTransaction<{
            actorId: string; targetId: string; moveId: string; move: BattleMoveDef;
            pair: NonNullable<BattleState['pairs'][number]>;
            sleepDebtBefore: number; fatigueApplied: number;
            outcome: BattleCheckResult | null;
        }>({
            kind: 'battle-check', action: `${actor}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                const move = this.host.data.battleMoves.find((m) => m.id === moveId);
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行命中/未命中事务' };
                if (!move) return { ok: false, reason: '战斗行动 XML 未定义' };
                const actorId = actor === 'player' ? 'player' : `ai:${actor}`;
                if (actorId !== 'player') return { ok: false, reason: 'AI 命中/未命中结算尚未启用（等待 AI 行动阶段）' };
                const us = battle.combatants.find((a) => a.id === actorId);
                const pair = battle.pairs.find((p) => p.us === actorId);
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!us || !pair || !them) return { ok: false, reason: '战场配对或目标不存在' };
                if (us.modeId !== this.currentAttackMode?.id || us.modeItemUid !== (this.currentAttackMode?.itemUid ?? null))
                    return { ok: false, reason: '战场记录的攻击模式与当前玩家模式不一致' };
                const modes = playerAttackModes(this.host.data, this.host.inv);
                const mode = modes.find((m) => m.id === us.modeId && m.itemUid === us.modeItemUid) ?? null;
                const conditions = new Set([...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id));
                const validation = validatePlayerAttackMode({ data: this.host.data, inv: this.host.inv,
                    mode, playerConditions: conditions });
                if (validation.resolution !== 'known' || !validation.canAttack) {
                    return { ok: false, reason: `玩家攻击模式校验未通过: ${validation.reason}`,
                        detail: { validation } };
                }
                const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
                const effectivePair = effectiveBattle.pairs.find((p) => p.us === pair.us && p.them === pair.them)!;
                const availability = checkBattleMoveAvailability(effectiveBattle, effectivePair, move);
                if (availability.status !== 'available') {
                    return { ok: false, reason: `行动不可用: ${availability.reason}`,
                        detail: { availability } };
                }
                if (move.chanceType[1] === 7)
                    return { ok: false, reason: '撤退 CheckRetreat 判定在后续阶段结算' };
                return { ok: true, value: {
                    actorId, targetId: them.id, moveId, move, pair,
                    sleepDebtBefore: this.sleepDebt, fatigueApplied: 0, outcome: null,
                } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const us = battle.combatants.find((a) => a.id === value.actorId)!;
                const them = battle.combatants.find((a) => a.id === value.targetId)!;
                const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
                const outcome = evaluateBattleMoveSuccess({
                    move: value.move, pair: value.pair, us, them, battle, tileLight,
                    precip: this.weather?.bPrecip ?? false, rng: txRng,
                });
                if (!outcome.supported) throw Error(outcome.reason);
                value.outcome = outcome;
                value.sleepDebtBefore = this.sleepDebt;
                value.fatigueApplied = value.move.fatigue * us.fatigueModifier;
                this.sleepDebt = value.sleepDebtBefore + value.fatigueApplied;
                us.moveLastId = value.moveId;
                us.targetLastId = value.targetId;
                this.battleLastCheck = {
                    actorId: value.actorId, targetId: value.targetId, moveId: value.moveId,
                    success: outcome.success, branch: outcome.branch, chanceType: [...outcome.chanceType] as [number, number, number],
                    chance: outcome.chance, rolls: [...outcome.rolls], draws: outcome.draws,
                    attackType: outcome.attackType, modifier: outcome.modifier,
                    targetAsleep: outcome.targetAsleep, usSpotted: outcome.usSpotted,
                    formula: outcome.formula,
                    fatigue: value.move.fatigue, fatigueModifier: us.fatigueModifier,
                    fatigueApplied: value.fatigueApplied,
                    sleepDebtBefore: value.sleepDebtBefore, sleepDebtAfter: this.sleepDebt,
                    pairRange: value.pair.range, effectiveRange: effectiveRange(value.pair, us),
                    actorModeId: us.modeId, actorModeItemUid: us.modeItemUid,
                };
                if (fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (fault === 'validate-fail') return '审计校验失败';
                if (!value.outcome || !this.battleLastCheck) return '未记录命中/未命中结果';
                if (this.battleLastCheck.success !== value.outcome.success) return '命中结果与记录不一致';
                if (this.battleLastCheck.rolls.length !== value.outcome.draws) return '抽签记录数量不一致';
                if (this.sleepDebt !== value.sleepDebtBefore + value.fatigueApplied) return '疲劳睡眠债不一致';
                const us = this.battle?.combatants.find((a) => a.id === value.actorId);
                if (!us || us.moveLastId !== value.moveId || us.targetLastId !== value.targetId)
                    return 'moveLast/targetLast 未记录';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                check: this.battleLastCheck,
                outcome: value?.outcome ?? null,
                battleUnchanged: JSON.stringify(this.battle) === battleBefore,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交命中/未命中判定、疲劳睡眠债与 moveLast/targetLast；未应用伤口、条件、弹药或耐久',
        });
        this.recordCombatTransaction(result.record);
        return { record: result.record, check: result.value ? this.battleLastCheck : null };
    }

    runCombatTransactionAIWound(creatureId: number, rolls: number[] = [],
        options: { modeId?: number; fault?: 'apply-throw' | 'validate-fail' } = {}): {
        record: CombatTransactionRecord; hit: {
            slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
            infection: number; pain: number; healed: boolean; conditions: number[];
        } | null; state: AIWoundState | null;
    } {
        const rng = makeArrayRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const coreBefore = this.combatCoreFingerprint();
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const result = runCombatTransaction<{
            creatureId: number; mode: PlayerAttackMode; cutRoll: number; bluntRoll: number;
            level: { cut: number; blunt: number } | null;
            hit: { slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
                infection: number; pain: number; healed: boolean; conditions: number[] } | null;
            state: AIWoundState | null; unsupported: string[];
        }>({
            kind: 'battle-check', action: `ai-wound:${creatureId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: '目标 AI 不存在' };
                if (c.initialWoundUnresolved)
                    return { ok: false, reason: '目标 AI 的初始伤口尚未结算，禁止叠加战斗伤口事务' };
                const battle = this.battle;
                const pair = battle?.pairs.find((p) => p.us === 'player' && p.them === `ai:${c.id}`);
                if (!battle || !pair) return { ok: false, reason: '玩家与该 AI 尚未建立同格战斗配对' };
                const mode = options.modeId != null
                    ? playerAttackModes(this.host.data, this.host.inv).find((m) => m.id === options.modeId) ?? null
                    : this.currentAttackMode;
                if (!mode) return { ok: false, reason: '没有可用的玩家攻击模式' };
                const conditions = new Set([...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id));
                const validation = validatePlayerAttackMode({ data: this.host.data, inv: this.host.inv,
                    mode, playerConditions: conditions });
                if (validation.resolution !== 'known' || !validation.canAttack)
                    return { ok: false, reason: `玩家攻击模式校验未通过: ${validation.reason}`,
                        detail: { validation } };
                if (mode.type !== 0 && mode.type !== 1)
                    return { ok: false, reason: '攻击模式类型不是近战/远程，无法计算 GetWoundLevel' };
                const playerActor = battle.combatants.find((a) => a.id === 'player');
                if (!playerActor || playerActor.modeId !== mode.id || playerActor.modeItemUid !== mode.itemUid)
                    return { ok: false, reason: '战场记录的攻击模式与当前玩家模式不一致' };
                return { ok: true, value: { creatureId, mode, cutRoll: 0, bluntRoll: 0,
                    level: null, hit: null, state: null, unsupported: [] } };
            },
            apply: (value, txRng) => {
                const c = this.ai.creatures.find((v) => v.id === creatureId)!;
                const cutRoll = txRng();
                const bluntRoll = txRng();
                const level = sampleWoundLevel(value.mode, this.stats.stats.AttDmgMult, cutRoll, bluntRoll);
                const ctx = new AIWoundContext(this.host.data, c, {
                    nowMs: () => this.host.gameNowMs?.() ?? 0,
                    onUnsupported: (text) => value.unsupported.push(text),
                });
                const hit = ctx.causeWound({ blunt: level.blunt, cut: level.cut,
                    pen: value.mode.penetration, source: this.playerName, weapon: value.mode.name, rng: txRng });
                if (!hit) throw Error('AI 伤口结算失败');
                value.cutRoll = cutRoll;
                value.bluntRoll = bluntRoll;
                value.level = level;
                value.hit = hit;
                value.state = ctx.snapshot();
                const actor = this.battle?.combatants.find((a) => a.id === `ai:${c.id}`);
                if (actor) {
                    actor.conditions = [...c.conditions];
                    actor.asleep = c.asleep;
                }
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c || !value.hit) return '未记录 AI 伤口结果';
                if (!isAIWoundState(c.wounds)) return 'AI 伤口未写入版本化状态';
                const slot = c.wounds.slots.find((s) => s.id === value.hit!.slotId);
                if (!slot) return '目标伤口槽未找到';
                if (slot.cut <= 0 && slot.blunt <= 0) return '目标伤口槽没有伤害数值';
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore)
                    return '玩家伤口系统被意外修改';
                const actor = this.battle?.combatants.find((a) => a.id === `ai:${c.id}`);
                if (!actor || JSON.stringify(actor.conditions) !== JSON.stringify(c.conditions) ||
                    actor.asleep !== c.asleep) return 'BattleActor 状态未同步';
                return null;
            },
            restore: () => { this.restoreCombatWorldSnapshot(snapshot); },
            detail: (value) => ({
                creatureId, modeId: value?.mode.id ?? null,
                cutRoll: value?.cutRoll ?? null, bluntRoll: value?.bluntRoll ?? null,
                level: value?.level ?? null, hit: value?.hit ?? null,
                unsupported: value?.unsupported ?? [],
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交 AI 伤口等级/部位/阈值与生命体征；玩家伤口不变，未结算死亡或掉落',
        });
        this.recordCombatTransaction(result.record);
        const c = this.ai.creatures.find((v) => v.id === creatureId);
        return { record: result.record, hit: result.value?.hit ?? null,
            state: c && isAIWoundState(c.wounds) ? c.wounds : null };
    }

    runCombatTransactionPlayerAttack(actor: 'player' | number, moveId: string, rolls: RollInput = [],
        options: { fault?: string; suppressRecord?: boolean; suppressEmit?: boolean; skipAvailabilityCheck?: boolean;
            targetId?: string } = {}): {
        record: CombatTransactionRecord; check: BattleLastCheck | null;
        exchange: BattleLastExchange | null; aiDeath?: BattleAIDeathSettlement | null;
    } {
        type PlayerAttackValue = {
            actorId: 'player'; targetId: string; creatureId: number; moveId: string;
            move: BattleMoveDef; mode: PlayerAttackMode; modeDef: AttackModeDef;
            pair: BattleState['pairs'][number]; us: BattleActor; them: BattleActor;
            outcome: BattleCheckResult | null; check: BattleLastCheck | null;
            exchange: BattleLastExchange | null; aiDeath: BattleAIDeathSettlement | null;
            messages: { text: string; color?: number }[]; unsupported: string[];
        };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const unsupportedBefore = this.unsupported.length;
        const coreBefore = this.combatCoreFingerprint();
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const playerConditionsBefore = JSON.stringify([...this.host.conditions.entries()]
            .filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]));
        const playerVitalsBefore = JSON.stringify({ blood: this.host.vitals.blood, immune: this.host.vitals.immune,
            pain: this.host.vitals.pain, coreTemp: this.host.vitals.coreTemp });
        const result = runCombatTransaction<PlayerAttackValue>({
            kind: 'battle-attack', action: `${actor}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                if (actor !== 'player') return { ok: false, reason: 'AI 攻击结算尚未启用（等待 AI 行动阶段）' };
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行玩家攻击事务' };
                const move = this.host.data.battleMoves.find((m) => m.id === moveId);
                if (!move) return { ok: false, reason: '战斗行动 XML 未定义' };
                if (moveId !== '90.33' && moveId !== '90.41')
                    return { ok: false, reason: `阶段八仅结算标准攻击 90.33/90.41，行动 ${moveId} 未启用` };
                if (!move.groups.includes('offense'))
                    return { ok: false, reason: '阶段八仅结算攻击行动（bOffense）' };
                const data = this.host.data;
                const allVectors = [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vPairConditions, ...move.consequences.vUsFailConditions,
                    ...move.consequences.vThemFailConditions, ...move.consequences.vPairFailConditions];
                for (const vec of allVectors) {
                    if (vec[1] !== 0)
                        return { ok: false, reason: `行动条件 ${vec[0]} 的 Succeeds 分支(${vec[1]})尚未结算` };
                    if (!data.conditions.has(Math.abs(vec[0])))
                        return { ok: false, reason: `行动引用的条件 ${Math.abs(vec[0])} 未定义` };
                }
                for (const vec of [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vUsFailConditions, ...move.consequences.vThemFailConditions]) {
                    const issue = this.combatConditionApplicationIssue(vec[0], 'actor');
                    if (issue) return { ok: false, reason: `行动条件 ${vec[0]} 未结算: ${issue}` };
                }
                for (const vec of [...move.consequences.vPairConditions, ...move.consequences.vPairFailConditions]) {
                    if (vec[0] < 0) return { ok: false, reason: '负向配对条件移除效果尚未结算' };
                    const mech = pairConditionMechanic(data, vec[0]);
                    if (mech === 'missing') return { ok: false, reason: `配对条件 ${vec[0]} 定义缺失` };
                    if (mech === 'deferred') return { ok: false, reason: `配对条件 ${vec[0]} 尚未结算` };
                }
                const us = battle.combatants.find((a) => a.id === 'player');
                const pair = options.targetId
                    ? battle.pairs.find((p) => p.us === 'player' && p.them === options.targetId)
                    : battle.pairs.find((p) => p.us === 'player');
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!us || !pair || !them) return { ok: false, reason: options.targetId
                    ? `玩家目标 ${options.targetId} 的 CombatPair 不存在` : '玩家战场配对或目标不存在' };
                const sameFaction = this.sameFactionAttackIssue(battle, 'player', them.id);
                if (sameFaction) return { ok: false, reason: sameFaction };
                const c = this.ai.creatures.find((v) => `ai:${v.id}` === pair.them);
                if (!c || them.creatureId !== c.id)
                    return { ok: false, reason: '目标不是真实同格 AI 生物' };
                if (pair.usSpotted == null || pair.themSpotted == null)
                    return { ok: false, reason: 'CombatPair 视野标志未解析' };
                if (us.modeId !== this.currentAttackMode?.id ||
                    us.modeItemUid !== (this.currentAttackMode?.itemUid ?? null))
                    return { ok: false, reason: '战场记录的攻击模式与当前玩家模式不一致' };
                const modes = playerAttackModes(data, this.host.inv);
                const mode = modes.find((m) => m.id === us.modeId && m.itemUid === us.modeItemUid) ?? null;
                if (!mode) return { ok: false, reason: '当前攻击模式无法从真实装备/基础模板解析' };
                const modeDef = data.creatures.attackModes.get(mode.id);
                if (!modeDef) return { ok: false, reason: `攻击模式 ${mode.id} 的 XML 定义缺失` };
                if (modeDef.transfer)
                    return { ok: false, reason: '攻击模式 bTransfer=1 的转移弹体/散落分支尚未结算' };
                if (mode.type !== 0 && mode.type !== 1)
                    return { ok: false, reason: '攻击模式类型不是近战/远程' };
                const conditions = new Set([...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id));
                const validation = validatePlayerAttackMode({ data, inv: this.host.inv,
                    mode, playerConditions: conditions });
                if (validation.resolution !== 'known' || !validation.canAttack)
                    return { ok: false, reason: `玩家攻击模式校验未通过: ${validation.reason}`,
                        detail: { validation } };
                const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
                const effectivePair = effectiveBattle.pairs.find((p) => p.us === pair.us && p.them === pair.them)!;
                const availabilityBattle: BattleState = {
                    ...effectiveBattle,
                    combatants: effectiveBattle.combatants.map((a) => a.id === 'player'
                        ? { ...a, modeId: mode.id, modeType: mode.type, modeRange: mode.range,
                            chargesLeft: mode.chargesLeft, modeItemUid: mode.itemUid, equipped: true }
                        : a),
                };
                if (!options.skipAvailabilityCheck) {
                    const availability = checkBattleMoveAvailability(availabilityBattle, effectivePair, move);
                    if (availability.status !== 'available')
                        return { ok: false, reason: `行动不可用: ${availability.reason}`,
                            detail: { availability } };
                }
                if (mode.itemUid != null) {
                    const item = this.host.inv.items.get(mode.itemUid);
                    if (!item) return { ok: false, reason: '攻击武器实例不存在' };
                    if (item.components.length > 0)
                        return { ok: false, reason: '武器部件耐久/损坏分支尚未结算' };
                    const chargeIssue = checkModeChargeSupply(data, this.host.inv, mode.itemUid, modeDef);
                    if (chargeIssue) return { ok: false, reason: chargeIssue };
                }
                if (c.initialWoundUnresolved)
                    return { ok: false, reason: '目标 AI 的初始伤口尚未结算，禁止攻击结算' };
                if (c.wounds != null && !isAIWoundState(c.wounds))
                    return { ok: false, reason: '目标 AI 伤口状态不是版本化结构，无法安全结算' };
                if (isAIWoundState(c.wounds) && c.wounds.slots.some((s) => s.cutArmor > 0 || s.bluntArmor > 0))
                    return { ok: false, reason: '目标护甲减伤/装备耐久分支尚未结算' };
                const equipIssue = checkSettledBlankEquipment(data, c.templateId);
                if (equipIssue) return { ok: false, reason: equipIssue };
                const fatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                if (fatal.length > 0)
                    return { ok: false, reason: `目标已处于致命状态(${fatal.join(',')})，死亡结算尚未启用` };
                if (!(c.vitals.blood > 0))
                    return { ok: false, reason: '目标生命体征异常，死亡结算尚未启用' };
                return { ok: true, value: {
                    actorId: 'player', targetId: them.id, creatureId: c.id, moveId, move, mode, modeDef,
                    pair, us, them, outcome: null, check: null, exchange: null, aiDeath: null,
                    messages: [], unsupported: [],
                } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const pair = value.pair;
                const us = value.us;
                const them = value.them;
                const c = this.ai.creatures.find((v) => v.id === value.creatureId)!;
                const mode = value.mode;
                const modeDef = value.modeDef;
                const data = this.host.data;
                const inv = this.host.inv;
                const allRolls: number[] = [];
                const draw = () => {
                    const v = txRng();
                    allRolls.push(v);
                    return v;
                };
                const ctx = new AIWoundContext(data, c, {
                    nowMs: () => this.host.gameNowMs?.() ?? 0,
                    message: (text, color) => value.messages.push({ text, color }),
                    onUnsupported: (text) => value.unsupported.push(text),
                });
                const nowMs = this.host.gameNowMs?.() ?? 0;
                const syncPlayerActor = () => {
                    us.conditions = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                    us.asleep = this.asleep;
                };
                const exchange: BattleLastExchange = {
                    actorId: value.actorId, targetId: value.targetId, moveId: value.moveId,
                    modeId: mode.id, modeType: mode.type, modeItemUid: mode.itemUid,
                    success: false, branch: '', chanceType: [...value.move.chanceType] as [number, number, number],
                    chance: null, checkRolls: [], rolls: allRolls, draws: 0, formula: null,
                    forceAwake: null, targetAsleepBefore: them.asleep, targetAsleepAfter: them.asleep,
                    pairUsSpottedBefore: pair.usSpotted, pairUsSpottedAfter: pair.usSpotted,
                    usConditionsDeferred: [], themConditionsDeferred: [], attackerConditionsDeferred: [],
                    usConditionsApplied: [], themConditionsApplied: [], attackerConditionsApplied: [],
                    pairConditions: [], attack: null, discharge: null,
                    fatigue: { base: value.move.fatigue, modifier: us.fatigueModifier, applied: 0,
                        sleepDebtBefore: this.sleepDebt, sleepDebtAfter: this.sleepDebt },
                    postCheck: { usSpottedBefore: pair.usSpotted, recomputed: false,
                        usSpottedAfter: pair.usSpotted, flatRoll: null, wakeForceAwake: null },
                    finalTarget: { conditions: [...c.conditions], asleep: c.asleep, vitals: { ...c.vitals },
                        woundsVersion: isAIWoundState(c.wounds) ? 1 : null, fatalConditions: [] },
                    unsupported: value.unsupported, messages: value.messages,
                };
                const syncTargetActor = () => {
                    them.conditions = [...c.conditions];
                    them.asleep = c.asleep;
                    them.movesLeft = c.movesLeft;
                };
                const setPairSpotted = (spotted: boolean) => {
                    pair.usSpotted = spotted;
                    const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
                    if (inverse) inverse.themSpotted = spotted;
                };
                const getPairSpotted = (): boolean => {
                    if (pair.usSpotted === true) return true;
                    if (pair.usSpotted == null) throw Error('CombatPair.UsSpotted 未解析');
                    const seen = this.aiSeesPlayer(c);
                    setPairSpotted(seen);
                    return seen;
                };
                if (value.move.groups.includes('offense')) {
                    const fa = ctx.forceAwake(draw);
                    exchange.forceAwake = fa;
                    syncTargetActor();
                }
                us.moveLastId = value.moveId;
                us.targetLastId = value.targetId;
                this.syncBattlePairSight(battle);
                if (!them.asleep) getPairSpotted();
                const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
                const outcome = evaluateBattleMoveSuccess({
                    move: value.move, pair, us, them, battle, tileLight,
                    precip: this.weather?.bPrecip ?? false, rng: draw,
                });
                if (!outcome.supported) throw Error(outcome.reason);
                value.outcome = outcome;
                exchange.success = outcome.success;
                exchange.branch = outcome.branch;
                exchange.chanceType = [...outcome.chanceType] as [number, number, number];
                exchange.chance = outcome.chance;
                exchange.checkRolls = [...outcome.rolls];
                exchange.formula = outcome.formula;
                const consequence = outcome.success
                    ? { us: value.move.consequences.vUsConditions, them: value.move.consequences.vThemConditions,
                        pair: value.move.consequences.vPairConditions }
                    : { us: value.move.consequences.vUsFailConditions, them: value.move.consequences.vThemFailConditions,
                        pair: value.move.consequences.vPairFailConditions };
                exchange.usConditionsApplied = consequence.us.map((v) =>
                    this.applyCombatConditionVector(value.actorId, v, draw, nowMs));
                exchange.themConditionsApplied = consequence.them.map((v) =>
                    this.applyCombatConditionVector(value.targetId, v, draw, nowMs));
                exchange.usConditionsDeferred = [];
                exchange.themConditionsDeferred = [];
                syncPlayerActor();
                syncTargetActor();
                const playerHas = (id: number) => (this.host.conditions.get(id) ?? 0) > 0;
                const dischargeSetter = (): NonNullable<BattleLastExchange['discharge']> => {
                    const rec: NonNullable<BattleLastExchange['discharge']> = {
                        weaponItemUid: mode.itemUid, weaponDurabilityBefore: null, weaponDurabilityAfter: null,
                        degradeCalls: 0, degradeRecords: [], extraDegrade: false,
                        chargesRemoved: [], chargeProfiles: [],
                    };
                    if (mode.itemUid != null) {
                        const item = inv.items.get(mode.itemUid);
                        if (!item) throw Error('攻击武器不存在，无法结算耐久/放电');
                        rec.weaponDurabilityBefore = item.durability;
                        rec.degradeRecords.push(...degradeItemUse(inv, mode.itemUid));
                        rec.degradeCalls++;
                        if (modeDef.chargeProfileIds.length > 0) {
                            const charged = dischargeModeCharges(data, inv, mode.itemUid, modeDef);
                            rec.chargesRemoved = charged.removed;
                            rec.chargeProfiles = charged.profiles;
                        }
                        const noDouble = (mode.type === 0 && playerHas(50)) || (mode.type === 1 && playerHas(87));
                        if (!noDouble) {
                            rec.degradeRecords.push(...degradeItemUse(inv, mode.itemUid));
                            rec.degradeCalls++;
                            rec.extraDegrade = true;
                        }
                        const after = inv.items.get(mode.itemUid);
                        if (!after) throw Error('攻击武器在结算中丢失');
                        rec.weaponDurabilityAfter = after.durability;
                        const refreshed = playerAttackModes(data, inv).find((m) => m.key === mode.key) ?? null;
                        us.chargesLeft = refreshed ? refreshed.chargesLeft : null;
                    }
                    return rec;
                };
                const attackSetter = () => {
                    if (exchange.attack) throw Error('重复 Attack 条件未结算');
                    const oldUsSpotted = getPairSpotted();
                    let spottedRoll: number | null = null;
                    let newUsSpotted: boolean;
                    if (mode.type !== 0) {
                        spottedRoll = draw();
                        newUsSpotted = spottedRoll < 0.1;
                    } else {
                        newUsSpotted = true;
                    }
                    setPairSpotted(newUsSpotted);
                    const cutRoll = draw();
                    const bluntRoll = draw();
                    const level = sampleWoundLevel(mode, us.attDmgMult, cutRoll, bluntRoll);
                    let multiplier = 1;
                    let reason = 'normal';
                    let wakeForceAwake: BattleLastExchange['forceAwake'] = null;
                    let wound: NonNullable<NonNullable<BattleLastExchange['attack']>['wound']> | null = null;
                    if (them.asleep) {
                        if (mode.type === 1) {
                            multiplier = 3;
                            reason = 'asleep-ranged';
                        } else {
                            const wakeRoll = draw();
                            if (wakeRoll > them.sleepAwareness) {
                                multiplier = 3;
                                reason = 'asleep-unaware';
                            } else {
                                wakeForceAwake = ctx.forceAwake(draw);
                                syncTargetActor();
                                reason = 'asleep-woken';
                            }
                        }
                    } else if (oldUsSpotted === false) {
                        multiplier = 2;
                        reason = 'unspotted';
                    }
                    if (reason !== 'asleep-woken') {
                        const hit = ctx.causeWound({
                            blunt: level.blunt * multiplier, cut: level.cut * multiplier,
                            pen: mode.penetration, source: this.playerName, weapon: mode.name, rng: draw,
                        });
                        if (!hit) throw Error('AI 伤口结算失败');
                        wound = hit;
                        exchange.attackerConditionsApplied = this.applyCombatAttackerConditions(
                            value.actorId, mode.attackerConditions, draw, nowMs);
                        exchange.attackerConditionsDeferred = [];
                        syncPlayerActor();
                        syncTargetActor();
                    }
                    exchange.attack = {
                        oldUsSpotted, spottedRoll, newUsSpotted, cutRoll, bluntRoll,
                        levelBeforeMultiplier: level, multiplier, multiplierReason: reason,
                        wakeForceAwake, wound,
                    };
                    exchange.discharge = dischargeSetter();
                };
                for (const vec of consequence.pair) {
                    const id = vec[0];
                    const mech = pairConditionMechanic(data, id);
                    if (mech === 'attack') {
                        attackSetter();
                        exchange.pairConditions.push({ id, effect: 'attack', applied: true });
                    } else if (mech === 'discharge') {
                        if (exchange.discharge) throw Error('重复 Discharge 条件未结算');
                        const rec = dischargeSetter();
                        exchange.discharge = rec;
                        exchange.pairConditions.push({ id, effect: 'discharge', applied: true, detail: rec });
                    } else if (mech === 'scatter-missile') {
                        exchange.pairConditions.push({ id, effect: 'scatter-missile', applied: true,
                            detail: { chargesUsed: 0 } });
                    } else if (mech === 'trip') {
                        const trip = this.applyTripKnockdown(value.actorId, nowMs, draw);
                        syncPlayerActor();
                        syncTargetActor();
                        exchange.pairConditions.push({ id, effect: 'trip', applied: true, detail: trip });
                    } else if (mech === 'change-range') {
                        const def = data.conditions.get(id);
                        const delta = def?.modifiers[0] ?? (id === 138 ? -1 : 1);
                        const change = this.applyBattlePairChangeRange(battle, pair, delta);
                        syncPlayerActor();
                        syncTargetActor();
                        exchange.pairConditions.push({ id, effect: 'change-range', applied: true, detail: change });
                    } else if (mech === 'change-range-all') {
                        const def = data.conditions.get(id);
                        const delta = def?.modifiers[0] ?? 1;
                        const changes = battle.pairs.filter((p) => p.us === value.actorId)
                            .map((p) => ({ pair: p.us + '->' + p.them,
                                ...this.applyBattlePairChangeRange(battle, p, delta) }));
                        syncPlayerActor();
                        syncTargetActor();
                        exchange.pairConditions.push({ id, effect: 'change-range-all', applied: true, detail: changes });
                    } else if (mech === 'faction-rep') {
                        const detail = this.applyCombatFactionRepCondition(pair, id, battle, nowMs, draw);
                        exchange.pairConditions.push({ id, effect: 'faction-rep', applied: true, detail });
                    } else if (mech === 'deferred') {
                        throw Error(`配对条件 ${id} 尚未结算`);
                    } else {
                        throw Error(`配对条件 ${id} 定义缺失`);
                    }
                }
                const fatigueBefore = this.sleepDebt;
                const fatigueApplied = value.move.fatigue * us.fatigueModifier;
                this.sleepDebt = fatigueBefore + fatigueApplied;
                exchange.fatigue = { base: value.move.fatigue, modifier: us.fatigueModifier,
                    applied: fatigueApplied, sleepDebtBefore: fatigueBefore, sleepDebtAfter: this.sleepDebt };
                const usSpottedBeforePost = pair.usSpotted;
                const recomputed = usSpottedBeforePost !== true;
                const usSpottedPost = getPairSpotted();
                exchange.postCheck.usSpottedBefore = usSpottedBeforePost;
                exchange.postCheck.recomputed = recomputed;
                exchange.postCheck.usSpottedAfter = usSpottedPost;
                if (!usSpottedPost) {
                    const flatRoll = draw();
                    exchange.postCheck.flatRoll = flatRoll;
                    if (them.asleep && flatRoll / value.move.detect <= them.sleepAwareness) {
                        const fa = ctx.forceAwake(draw);
                        exchange.postCheck.wakeForceAwake = fa;
                        syncTargetActor();
                    }
                }
                syncTargetActor();
                this.syncBattlePairSight(battle);
                const check: BattleLastCheck = {
                    actorId: value.actorId, targetId: value.targetId, moveId: value.moveId,
                    success: outcome.success, branch: outcome.branch,
                    chanceType: [...outcome.chanceType] as [number, number, number],
                    chance: outcome.chance, rolls: [...outcome.rolls], draws: outcome.draws,
                    attackType: outcome.attackType, modifier: outcome.modifier,
                    targetAsleep: outcome.targetAsleep, usSpotted: outcome.usSpotted,
                    formula: outcome.formula,
                    fatigue: value.move.fatigue, fatigueModifier: us.fatigueModifier,
                    fatigueApplied, sleepDebtBefore: fatigueBefore, sleepDebtAfter: this.sleepDebt,
                    pairRange: pair.range, effectiveRange: effectiveRange(pair, us),
                    actorModeId: us.modeId, actorModeItemUid: us.modeItemUid,
                };
                exchange.rolls = allRolls;
                exchange.draws = allRolls.length;
                exchange.targetAsleepAfter = them.asleep;
                exchange.pairUsSpottedAfter = pair.usSpotted;
                exchange.postCheck.usSpottedAfter = pair.usSpotted;
                exchange.finalTarget = {
                    conditions: [...c.conditions], asleep: c.asleep, vitals: { ...c.vitals },
                    woundsVersion: isAIWoundState(c.wounds) ? 1 : null,
                    fatalConditions: c.conditions.filter((id) => data.conditions.get(id)?.fatal),
                };
                this.syncBattlePairSight(battle);
                value.check = check;
                value.exchange = exchange;
                this.battleLastCheck = check;
                this.battleLastExchange = exchange;
                this.syncActorCover(us);
                const targetDead = c.conditions.some((id) => data.conditions.get(id)?.fatal) ||
                    !(c.vitals.blood > 0);
                if (targetDead) {
                    const pre = this.aiDeathPreflight(c.id);
                    if (!pre.ok) throw Error(`AI 死亡预检失败: ${pre.reason}`);
                    const settlement = this.applyAIDeathSettlement(pre.value, draw,
                        options.fault === 'drop-fail' ? 'drop-fail' : undefined);
                    value.aiDeath = settlement;
                    exchange.rolls = allRolls;
                    exchange.draws = allRolls.length;
                    value.messages.push(...settlement.messages);
                }
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!value.outcome || !value.check || !value.exchange)
                    return '未记录玩家攻击结果';
                const c = this.ai.creatures.find((v) => v.id === value.creatureId);
                if (value.aiDeath) {
                    if (c) return 'AI 死亡后仍在地图 CreatureWorld';
                    if (JSON.stringify(this.battleLastAIDeath) !== JSON.stringify(value.aiDeath))
                        return 'battleLastAIDeath 未写入';
                    if (this.battleLastCheck !== value.check) return 'battleLastCheck 未写入';
                    if (this.battleLastExchange !== value.exchange) return 'battleLastExchange 未写入';
                    if (this.battleLastCheck.success !== value.outcome.success) return '命中结果与记录不一致';
                    if (this.battleLastCheck.rolls.length !== value.outcome.draws) return '抽签记录数量不一致';
                    const fx = value.exchange.fatigue;
                    if (this.sleepDebt !== fx.sleepDebtBefore + fx.applied) return '疲劳睡眠债不一致';
                    if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore)
                        return '玩家伤口系统被意外修改';
                    if (JSON.stringify({ blood: this.host.vitals.blood, immune: this.host.vitals.immune,
                        pain: this.host.vitals.pain, coreTemp: this.host.vitals.coreTemp }) !== playerVitalsBefore)
                        return '玩家生命体征被意外修改';
                    if (value.mode.itemUid != null) {
                        const weapon = this.host.inv.items.get(value.mode.itemUid);
                        if (!weapon || weapon.durability < 0)
                            return '武器耐久在攻击后丢失或非法';
                        if (value.exchange.discharge?.weaponDurabilityAfter != null &&
                            weapon.durability !== value.exchange.discharge.weaponDurabilityAfter)
                            return '武器耐久与 Discharge 记录不一致';
                    }
                    if (value.aiDeath.battleAfter.closed) {
                        if (this.battle !== null) return 'AI 死亡后战场未关闭';
                        if (this.battleEntry !== null) return 'AI 死亡后 battleEntry 未清除';
                        if (this.blocked && this.blocked.kind === 'combat') return 'AI 死亡后战斗阻断未清除';
                    } else {
                        const them = this.battle?.combatants.find((a) => a.id === value.targetId);
                        if (them) return 'AI 死亡后仍留在 Battle';
                    }
                    return null;
                }
                if (!c) return '目标 AI 不存在';
                if (this.battleLastCheck !== value.check) return 'battleLastCheck 未写入';
                if (this.battleLastExchange !== value.exchange) return 'battleLastExchange 未写入';
                if (this.battleLastCheck.success !== value.outcome.success) return '命中结果与记录不一致';
                if (this.battleLastCheck.rolls.length !== value.outcome.draws) return '抽签记录数量不一致';
                const fx = value.exchange.fatigue;
                if (this.sleepDebt !== fx.sleepDebtBefore + fx.applied) return '疲劳睡眠债不一致';
                const us = this.battle?.combatants.find((a) => a.id === 'player');
                if (!us || us.moveLastId !== value.moveId || us.targetLastId !== value.targetId)
                    return 'moveLast/targetLast 未记录';
                const them = this.battle?.combatants.find((a) => a.id === value.targetId);
                if (!them || JSON.stringify(them.conditions) !== JSON.stringify(c.conditions) ||
                    them.asleep !== c.asleep) return '目标 BattleActor 未同步';
                if (JSON.stringify(this.host.wounds.snapshot()) !== playerWoundsBefore)
                    return '玩家伤口系统被意外修改';
                const expectedPlayerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                if (!us || JSON.stringify(us.conditions) !== JSON.stringify(expectedPlayerConds) ||
                    us.asleep !== this.asleep) return '玩家 BattleActor 未同步';
                if (JSON.stringify({ blood: this.host.vitals.blood, immune: this.host.vitals.immune,
                    pain: this.host.vitals.pain, coreTemp: this.host.vitals.coreTemp }) !== playerVitalsBefore)
                    return '玩家生命体征被意外修改';
                if (value.mode.itemUid != null) {
                    const weapon = this.host.inv.items.get(value.mode.itemUid);
                    if (!weapon || weapon.durability < 0)
                        return '武器耐久在攻击后丢失或非法';
                    if (value.exchange.discharge?.weaponDurabilityAfter != null &&
                        weapon.durability !== value.exchange.discharge.weaponDurabilityAfter)
                        return '武器耐久与 Discharge 记录不一致';
                }
                const fatal = c.conditions.filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (fatal.length > 0)
                    return `目标出现致命状态(${fatal.join(',')})，死亡结算尚未启用`;
                if (!(c.vitals.blood > 0))
                    return '目标生命体征归零，死亡结算尚未启用';
                if (value.exchange.attack?.wound && value.mode.type !== 0 && value.mode.type !== 1)
                    return '攻击模式类型非法';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.restoreSaveRawForRollback(saveRawBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: (value) => ({
                check: value?.check ?? null,
                exchange: value?.exchange ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
                unsupported: value?.unsupported ?? [],
            }),
            commitReason: '提交玩家攻击：目标伤口/生命体征、武器耐久/弹药消耗、疲劳、非致死条件效果、ChangeFactionRep 与 attackerConditions；死亡与掉落仍延后',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        if (!options.suppressEmit && result.record.status === 'committed' && result.value) {
            for (const msg of result.value.messages) this.emit(msg.text, msg.color ?? COLORS.default);
        }
        return { record: result.record, check: result.value?.check ?? null,
            exchange: result.value?.exchange ?? null, aiDeath: result.value?.aiDeath ?? null };
    }

    runCombatTransactionAIAttack(creatureId: number, moveId: string, rolls: RollInput = [],
        options: { fault?: string; suppressRecord?: boolean; skipAvailabilityCheck?: boolean;
            targetId?: string } = {}): {
        record: CombatTransactionRecord; exchange: BattleLastAIAttack | null;
        playerDeath?: BattlePlayerDeathSettlement | null;
    } {
        type AIAttackValue = {
            actorId: string; targetId: 'player'; moveId: string; creatureId: number;
            move: BattleMoveDef; modeDef: AttackModeDef;
            mode: NonNullable<AIEquipmentState['equippedAttackMode']>;
            pair: BattleState['pairs'][number];
            us: BattleActor; them: BattleActor; outcome: BattleCheckResult | null;
            exchange: BattleLastAIAttack | null; playerDeath: BattlePlayerDeathSettlement | null;
            aiConditionsBefore: string; aiWoundsBefore: string;
            messages: { text: string; color?: number }[]; unsupported: string[];
        };
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const unsupportedBefore = this.unsupported.length;
        const messagesBefore = this.messages.length;
        const coreBefore = this.combatCoreFingerprint();
        const playerWoundsBefore = JSON.stringify(this.host.wounds.snapshot());
        const result = runCombatTransaction<AIAttackValue>({
            kind: 'battle-ai-attack', action: `ai:${creatureId}:${moveId}`, rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                const battle = this.battle;
                if (!battle) return { ok: false, reason: '战场尚未创建，不能执行 AI 攻击事务' };
                const data = this.host.data;
                const move = data.battleMoves.find((m) => m.id === moveId);
                if (!move) return { ok: false, reason: '战斗行动 XML 未定义' };
                if (this.host.alive === false) return { ok: false, reason: '玩家已死亡，不能执行 AI 攻击' };
                if (this.asleep) return { ok: false, reason: '玩家睡眠中的 AI 攻击结算尚未启用' };
                const c = this.ai.creatures.find((v) => v.id === creatureId);
                if (!c) return { ok: false, reason: 'AI 攻击者不存在' };
                if (c.asleep) return { ok: false, reason: 'AI 睡眠中不能执行攻击' };
                if (c.initialWoundUnresolved)
                    return { ok: false, reason: 'AI 初始伤口尚未结算，禁止攻击' };
                if (c.wounds != null && !isAIWoundState(c.wounds))
                    return { ok: false, reason: 'AI 伤口状态不是版本化结构' };
                if (isAIWoundState(c.wounds) && c.wounds.slots.some((s) => s.cutArmor > 0 || s.bluntArmor > 0))
                    return { ok: false, reason: 'AI 护甲减伤/装备耐久分支尚未结算' };
                const equipmentReady = !!(c.equipment && !c.equipmentUnresolved && !c.startingTreasureUnresolved);
                let mode: AIAttackModeState;
                if (equipmentReady) {
                    const aiInvErrors = validateAIInventoryPlain(c.equipment!.inventory, data);
                    if (aiInvErrors.length > 0)
                        return { ok: false, reason: `AI 私有库存不变量失败: ${aiInvErrors.join('; ')}` };
                    const eqMode = c.equipment!.equippedAttackMode;
                    const indexedMode = c.equipment!.attackModes[c.equipment!.currentAttackModeIndex];
                    if (!eqMode || !indexedMode || indexedMode.modeId !== eqMode.modeId)
                        return { ok: false, reason: 'AI 当前攻击模式索引与装备状态不一致' };
                    mode = eqMode;
                } else {
                    const legacyIssue = checkSettledBlankEquipment(data, c.templateId);
                    if (legacyIssue) return { ok: false, reason: `${legacyIssue}；AI 初始装备尚未实例化` };
                    const mapping = mapCreatureEquipmentReadOnly(data, c.templateId);
                    if (!mapping || mapping.baseModes.length !== 1)
                        return { ok: false, reason: 'AI 模板基础攻击模式数量未解析' };
                    const baseMode = mapping.baseModes[0];
                    if (baseMode.resolution !== 'known')
                        return { ok: false, reason: `AI 基础攻击模式 ${baseMode.modeId} 未解析(${baseMode.resolution})` };
                    const baseDef = data.creatures.attackModes.get(baseMode.modeId);
                    if (!baseDef) return { ok: false, reason: `AI 攻击模式 ${baseMode.modeId} XML 缺失` };
                    mode = {
                        modeId: baseDef.id, name: baseDef.name, type: baseDef.type, range: baseDef.range,
                        damageCut: baseDef.damageCut, damageBlunt: baseDef.damageBlunt,
                        totalDamage: baseDef.damageCut + baseDef.damageBlunt, penetration: baseDef.penetration,
                        morale: baseDef.morale, transfer: baseDef.transfer,
                        chargeProfileIds: [...baseDef.chargeProfileIds], source: 'base', itemUid: null,
                        slotIndex: null, orderIndex: 0,
                    };
                }
                const modeDef = data.creatures.attackModes.get(mode.modeId);
                if (!modeDef) return { ok: false, reason: `AI 攻击模式 ${mode.modeId} XML 缺失` };
                if (modeDef.transfer || mode.transfer)
                    return { ok: false, reason: 'AI 攻击模式 bTransfer=1 转移弹体分支尚未结算' };
                if (modeDef.type !== 0 && modeDef.type !== 1)
                    return { ok: false, reason: 'AI 攻击模式类型不是近战/远程' };
                if (mode.itemUid != null) {
                    const modeItem = c.equipment!.inventory.items.find((it) => it.uid === mode.itemUid);
                    if (!modeItem) return { ok: false, reason: `AI 攻击模式物品 uid ${mode.itemUid} 不存在` };
                    if (modeItem.slotIndex == null) return { ok: false, reason: `AI 攻击模式物品 uid ${mode.itemUid} 未装备在槽位` };
                }
                if (modeDef.chargeProfileIds.length > 0) {
                    if (mode.itemUid == null)
                        return { ok: false, reason: 'AI 基础模式需要充能配置但没有关联物品实例' };
                    const restored = restoreAIInventory(data, c.id, c.equipment!.inventory);
                    if (restored.error || !restored.inv)
                        return { ok: false, reason: `AI 库存恢复失败: ${restored.error ?? 'unknown'}` };
                    const chargeIssue = checkModeChargeSupply(data, restored.inv, mode.itemUid, modeDef);
                    if (chargeIssue) return { ok: false, reason: `AI 弹药/充能未就绪: ${chargeIssue}` };
                }
                if (mode.itemUid != null) {
                    const restored = restoreAIInventory(data, c.id, c.equipment!.inventory);
                    if (restored.error || !restored.inv)
                        return { ok: false, reason: `AI 库存恢复失败: ${restored.error ?? 'unknown'}` };
                    const item = restored.inv.items.get(mode.itemUid);
                    if (!item) return { ok: false, reason: 'AI 攻击武器实例不存在' };
                    const noDouble = (modeDef.type === 0 && c.conditions.includes(50)) ||
                        (modeDef.type === 1 && c.conditions.includes(87));
                    const degradeCount = noDouble ? 1 : 2;
                    for (let i = 0; i < degradeCount; i++) degradeItemUse(restored.inv, mode.itemUid);
                    const intact = (uid: number, guard = 0): boolean => {
                        if (guard > 32) return false;
                        const it = restored.inv!.items.get(uid);
                        if (!it || !((Number.isFinite(it.durability) ? it.durability : 1) > 0)) return false;
                        for (const compUid of it.components) if (!intact(compUid, guard + 1)) return false;
                        return true;
                    };
                    if (!intact(mode.itemUid))
                        return { ok: false, reason: 'AI 武器或部件攻击后耐久耗尽，损坏替换分支尚未结算' };
                }
                const expectedMove = modeDef.type === 0 ? '90.33' : '90.41';
                const flurry = modeDef.type === 0 && moveId === '90.47';
                const pounce = modeDef.type === 0 && moveId === '90.39';
                const dragDown = modeDef.type === 0 && moveId === '90.46';
                if (moveId !== expectedMove && !flurry && !pounce && !dragDown)
                    return { ok: false, reason: `AI 攻击模式 ${modeDef.id} 仅结算标准攻击 ${expectedMove}` };
                if (!move.groups.includes('offense'))
                    return { ok: false, reason: '阶段十仅结算 AI 攻击行动（bOffense）' };
                const allVectors = [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vPairConditions, ...move.consequences.vUsFailConditions,
                    ...move.consequences.vThemFailConditions, ...move.consequences.vPairFailConditions];
                for (const vec of allVectors) {
                    if (vec[1] !== 0 && !(flurry && vec[0] === 140 && vec[1] === 1))
                        return { ok: false, reason: `行动条件 ${vec[0]} 的 Succeeds 分支(${vec[1]})尚未结算` };
                    if (!data.conditions.has(Math.abs(vec[0])))
                        return { ok: false, reason: `行动引用的条件 ${Math.abs(vec[0])} 未定义` };
                }
                for (const vec of [...move.consequences.vUsConditions, ...move.consequences.vThemConditions,
                    ...move.consequences.vUsFailConditions, ...move.consequences.vThemFailConditions]) {
                    const issue = this.combatConditionApplicationIssue(vec[0], 'actor');
                    if (issue) return { ok: false, reason: `行动条件 ${vec[0]} 未结算: ${issue}` };
                }
                for (const vec of [...move.consequences.vPairConditions, ...move.consequences.vPairFailConditions]) {
                    if (vec[0] < 0) return { ok: false, reason: '负向配对条件移除效果尚未结算' };
                    const mech = pairConditionMechanic(data, vec[0]);
                    if (mech === 'missing') return { ok: false, reason: `配对条件 ${vec[0]} 定义缺失` };
                    if (mech === 'deferred') return { ok: false, reason: `配对条件 ${vec[0]} 尚未结算` };
                }
                const actorId = `ai:${c.id}`;
                const targetId = options.targetId ?? 'player';
                const pair = battle.pairs.find((p) => p.us === actorId && p.them === targetId);
                const us = battle.combatants.find((a) => a.id === actorId);
                const them = battle.combatants.find((a) => a.id === targetId);
                if (!pair || !us || !them)
                    return { ok: false, reason: `AI ${actorId} 与目标 ${targetId} 的战场配对不存在` };
                const sameFaction = this.sameFactionAttackIssue(battle, actorId, targetId);
                if (sameFaction) return { ok: false, reason: sameFaction };
                if (targetId !== 'player')
                    return { ok: false, reason: `AI 对 AI 目标 ${targetId} 的攻击结算尚未启用` };
                if (pair.usSpotted == null || pair.themSpotted == null)
                    return { ok: false, reason: 'CombatPair 视野标志未解析' };
                const fatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                if (fatal.length > 0)
                    return { ok: false, reason: `AI 已处于致命状态(${fatal.join(',')})，死亡结算尚未启用` };
                if (!(c.vitals.blood > 0))
                    return { ok: false, reason: 'AI 生命体征异常，死亡结算尚未启用' };
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return { ok: false, reason: `玩家已处于致命状态(${playerFatal.join(',')})，死亡结算尚未启用` };
                if (!(this.host.vitals.blood > 0))
                    return { ok: false, reason: '玩家生命体征异常，死亡结算尚未启用' };
                const usClone: BattleActor = { ...us, conditions: [...us.conditions] };
                this.syncBattleActorFromCreature(usClone, c);
                usClone.modeId = modeDef.id;
                usClone.modeType = modeDef.type;
                usClone.modeRange = modeDef.range;
                usClone.chargesLeft = c.equipment ? aiEquipmentModeChargesLeft(data, c.equipment, mode) : null;
                usClone.equipped = true;
                usClone.modeItemUid = mode.itemUid;
                const themClone: BattleActor = { ...them, conditions: [...them.conditions] };
                this.syncBattlePlayerActor(themClone);
                const effectiveBattle = this.cloneBattleWithEffectiveSight(battle);
                const effectivePair = effectiveBattle.pairs.find((p) => p.us === pair.us && p.them === pair.them)!;
                const availabilityBattle: BattleState = {
                    ...effectiveBattle,
                    combatants: effectiveBattle.combatants.map((a) => a.id === usClone.id ? usClone :
                        a.id === themClone.id ? themClone : a),
                };
                if (!options.skipAvailabilityCheck) {
                    const availability = checkBattleMoveAvailability(availabilityBattle, effectivePair, move);
                    if (availability.status !== 'available')
                        return { ok: false, reason: `AI 行动不可用: ${availability.reason}`,
                            detail: { availability } };
                }
                return { ok: true, value: {
                    actorId, targetId: 'player', moveId, creatureId, move, modeDef, mode, pair, us, them,
                    outcome: null, exchange: null, playerDeath: null,
                    aiConditionsBefore: JSON.stringify(c.conditions),
                    aiWoundsBefore: JSON.stringify(c.wounds),
                    messages: [], unsupported: [],
                } };
            },
            apply: (value, txRng) => {
                const battle = this.battle!;
                const pair = value.pair;
                const us = value.us;
                const them = value.them;
                const c = this.ai.creatures.find((v) => v.id === value.creatureId)!;
                const modeDef = value.modeDef;
                const mode = value.mode;
                const data = this.host.data;
                const restoredAI = c.equipment ? restoreAIInventory(data, c.id, c.equipment.inventory) : null;
                if (restoredAI && (restoredAI.error || !restoredAI.inv))
                    throw Error(`AI 库存恢复失败: ${restoredAI.error ?? 'unknown'}`);
                const aiInv = restoredAI?.inv ?? null;
                const allRolls: number[] = [];
                const draw = () => { const v = txRng(); allRolls.push(v); return v; };
                const syncPlayerActor = () => {
                    const pa = battle.combatants.find((a) => a.id === 'player');
                    if (pa) this.syncBattlePlayerActor(pa);
                };
                const syncAiActor = () => {
                    const aa = battle.combatants.find((a) => a.id === value.actorId);
                    if (aa) this.syncBattleActorFromCreature(aa, c);
                };
                const syncCover = () => {
                    syncAiActor();
                    syncPlayerActor();
                    const aa = battle.combatants.find((a) => a.id === value.actorId);
                    const pa = battle.combatants.find((a) => a.id === 'player');
                    if (aa) this.syncActorCover(aa);
                    if (pa) this.syncActorCover(pa);
                };
                const nowMs = this.host.gameNowMs?.() ?? 0;
                const exchange: BattleLastAIAttack = {
                    actorId: value.actorId, targetId: 'player', moveId: value.moveId,
                    creatureId: value.creatureId, modeId: modeDef.id, modeType: modeDef.type,
                    modeRange: modeDef.range,
                    modeSource: mode.itemUid != null ? 'item' : 'base',
                    modeItemUid: mode.itemUid,
                    success: false, branch: '', chanceType: [...value.move.chanceType] as [number, number, number],
                    chance: null, checkRolls: [], rolls: allRolls, draws: 0, formula: null,
                    forceAwake: null, targetAsleepBefore: them.asleep, targetAsleepAfter: them.asleep,
                    pairUsSpottedBefore: pair.usSpotted, pairUsSpottedAfter: pair.usSpotted,
                    usConditionsDeferred: [], themConditionsDeferred: [], attackerConditionsDeferred: [],
                    usConditionsApplied: [], themConditionsApplied: [], attackerConditionsApplied: [],
                    pairConditions: [], attack: null, discharge: null,
                    fatigue: { base: value.move.fatigue, modifier: us.fatigueModifier, applied: 0,
                        sleepDebtBefore: c.sleepDebt, sleepDebtAfter: c.sleepDebt },
                    postCheck: { usSpottedBefore: pair.usSpotted, recomputed: false,
                        usSpottedAfter: pair.usSpotted, flatRoll: null, wakeForceAwake: null },
                    finalTarget: { conditions: [], vitals: { ...this.host.vitals },
                        woundsCount: this.host.wounds.snapshot().length, fatalConditions: [] },
                    unsupported: value.unsupported, messages: value.messages,
                };
                const setPairSpotted = (spotted: boolean) => {
                    pair.usSpotted = spotted;
                    const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
                    if (inverse) inverse.themSpotted = spotted;
                };
                const getPairSpotted = (): boolean => {
                    if (pair.usSpotted === true) return true;
                    if (pair.usSpotted == null) throw Error('CombatPair.UsSpotted 未解析');
                    const seen = this.canSeeCreature(c);
                    setPairSpotted(seen);
                    return seen;
                };
                const forceAwakePlayer = (): NonNullable<BattleLastAIAttack['forceAwake']> => {
                    const sleepDebtBefore = this.sleepDebt;
                    const wasAsleep = this.asleep;
                    const had18 = this.hasCondition(18);
                    const movesLeftBefore = this.movesLeft;
                    const sq = this.stats.stats.fSleepQuality;
                    const chance = 1 - sq + Math.max(0, (7 + 8 - 0) / 7);
                    const captured: number[] = [];
                    const wrapped = () => { const v = draw(); captured.push(v); return v; };
                    this.forceAwake(wrapped);
                    const rec = { chance, roll: captured[0], wasAsleep,
                        clearedAsleep: wasAsleep && !this.asleep,
                        removedCondition18: had18 && !this.hasCondition(18),
                        movesLeftBefore, movesLeftAfter: this.movesLeft,
                        sleepDebtBefore, sleepDebtAfter: this.sleepDebt };
                    syncPlayerActor();
                    return rec;
                };
                syncAiActor();
                syncPlayerActor();
                us.modeId = modeDef.id;
                us.modeType = modeDef.type;
                us.modeRange = modeDef.range;
                us.chargesLeft = c.equipment ? aiEquipmentModeChargesLeft(data, c.equipment, mode) : null;
                us.equipped = true;
                us.modeItemUid = mode.itemUid;
                if (value.move.groups.includes('offense')) {
                    const fa = forceAwakePlayer();
                    exchange.forceAwake = fa;
                    syncPlayerActor();
                }
                us.moveLastId = value.moveId;
                us.targetLastId = value.targetId;
                this.syncBattlePairSight(battle);
                if (!them.asleep) getPairSpotted();
                const tileLight = this.currentHex.type.lightLevels[this.timeOfDay] ?? 0;
                const outcome = evaluateBattleMoveSuccess({
                    move: value.move, pair, us, them, battle, tileLight,
                    precip: this.weather?.bPrecip ?? false, rng: draw,
                });
                if (!outcome.supported) throw Error(outcome.reason);
                value.outcome = outcome;
                exchange.success = outcome.success;
                exchange.branch = outcome.branch;
                exchange.chanceType = [...outcome.chanceType] as [number, number, number];
                exchange.chance = outcome.chance;
                exchange.checkRolls = [...outcome.rolls];
                exchange.formula = outcome.formula;
                const consequence = outcome.success
                    ? { us: value.move.consequences.vUsConditions, them: value.move.consequences.vThemConditions,
                        pair: value.move.consequences.vPairConditions }
                    : { us: value.move.consequences.vUsFailConditions, them: value.move.consequences.vThemFailConditions,
                        pair: value.move.consequences.vPairFailConditions };
                exchange.usConditionsApplied = consequence.us.map((v) =>
                    this.applyCombatConditionVector(value.actorId, v, draw, nowMs));
                exchange.themConditionsApplied = consequence.them.map((v) =>
                    this.applyCombatConditionVector(value.targetId, v, draw, nowMs));
                exchange.usConditionsDeferred = [];
                exchange.themConditionsDeferred = [];
                syncCover();
                const noopDischarge = (): NonNullable<BattleLastAIAttack['discharge']> => ({
                    weaponItemUid: null, weaponDurabilityBefore: null, weaponDurabilityAfter: null,
                    degradeCalls: 0, degradeRecords: [], extraDegrade: false,
                    chargesRemoved: [], chargeProfiles: [],
                });
                const dischargeSetter = (): NonNullable<BattleLastAIAttack['discharge']> => {
                    if (mode.itemUid == null) return noopDischarge();
                    if (!aiInv || !c.equipment) throw Error('AI 装备库存尚未实例化，无法结算耐久/放电');
                    const rec: NonNullable<BattleLastAIAttack['discharge']> = {
                        weaponItemUid: mode.itemUid, weaponDurabilityBefore: null, weaponDurabilityAfter: null,
                        degradeCalls: 0, degradeRecords: [], extraDegrade: false,
                        chargesRemoved: [], chargeProfiles: [],
                    };
                    const item = aiInv.items.get(mode.itemUid);
                    if (!item) throw Error('AI 攻击武器不存在，无法结算耐久/放电');
                    rec.weaponDurabilityBefore = item.durability;
                    rec.degradeRecords.push(...degradeItemUse(aiInv, mode.itemUid));
                    rec.degradeCalls++;
                    if (modeDef.chargeProfileIds.length > 0) {
                        const charged = dischargeModeCharges(data, aiInv, mode.itemUid, modeDef);
                        rec.chargesRemoved = charged.removed;
                        rec.chargeProfiles = charged.profiles;
                    }
                    const noDouble = (modeDef.type === 0 && c.conditions.includes(50)) ||
                        (modeDef.type === 1 && c.conditions.includes(87));
                    if (!noDouble) {
                        rec.degradeRecords.push(...degradeItemUse(aiInv, mode.itemUid));
                        rec.degradeCalls++;
                        rec.extraDegrade = true;
                    }
                    const after = aiInv.items.get(mode.itemUid);
                    rec.weaponDurabilityAfter = after ? after.durability : null;
                    const intact = (uid: number, guard = 0): boolean => {
                        if (guard > 32) return false;
                        const it = aiInv.items.get(uid);
                        if (!it || !((Number.isFinite(it.durability) ? it.durability : 1) > 0)) return false;
                        for (const compUid of it.components) if (!intact(compUid, guard + 1)) return false;
                        return true;
                    };
                    if (!intact(mode.itemUid))
                        throw Error('AI 武器或部件耐久耗尽，损坏替换分支尚未结算');
                    c.equipment!.inventory = aiInv.capturePlainState();
                    c.equipment!.equippedAttackMode =
                        c.equipment!.attackModes[c.equipment!.currentAttackModeIndex] ?? c.equipment!.equippedAttackMode;
                    const invErrors = validateAIInventoryPlain(c.equipment!.inventory, data);
                    if (invErrors.length > 0)
                        throw Error(`AI 私有库存不变量失败: ${invErrors.join('; ')}`);
                    us.chargesLeft = aiEquipmentModeChargesLeft(data, c.equipment!, c.equipment!.equippedAttackMode);
                    syncAiActor();
                    return rec;
                };
                const attacks: BattleAIAttackHit[] = [];
                const attackSetter = () => {
                    const oldUsSpotted = getPairSpotted();
                    let spottedRoll: number | null = null;
                    let newUsSpotted: boolean;
                    if (modeDef.type !== 0) {
                        spottedRoll = draw();
                        newUsSpotted = spottedRoll < 0.1;
                    } else {
                        newUsSpotted = true;
                    }
                    setPairSpotted(newUsSpotted);
                    const cutRoll = draw();
                    const bluntRoll = draw();
                    const level = sampleWoundLevel(modeDef, us.attDmgMult, cutRoll, bluntRoll);
                    let multiplier = 1;
                    let reason = 'normal';
                    let wakeForceAwake: BattleLastAIAttack['forceAwake'] = null;
                    let wound: NonNullable<NonNullable<BattleLastAIAttack['attack']>['wound']> | null = null;
                    if (them.asleep) {
                        if (modeDef.type === 1) {
                            multiplier = 3;
                            reason = 'asleep-ranged';
                        } else {
                            const wakeRoll = draw();
                            if (wakeRoll > them.sleepAwareness) {
                                multiplier = 3;
                                reason = 'asleep-unaware';
                            } else {
                                wakeForceAwake = forceAwakePlayer();
                                reason = 'asleep-woken';
                            }
                        }
                    } else if (oldUsSpotted === false) {
                        multiplier = 2;
                        reason = 'unspotted';
                    }
                    let woundChanges: CombatWoundChange[] = [];
                    if (reason !== 'asleep-woken') {
                        const template = data.creatures.templates.get(c.templateId);
                        const aiName = template?.namePrivate || template?.namePublic || `AI#${c.id}`;
                        const visible = this.canSeeCreature(c);
                        const sourceName = visible ? aiName : 'Unknown Assailant';
                        const weaponName = visible ? modeDef.name : '';
                        const woundBefore = this.captureConditionWoundState('player');
                        const w = this.host.wounds.causeWound(level.blunt * multiplier, level.cut * multiplier, {
                            rng: draw, pen: modeDef.penetration, param4: sourceName, param5: weaponName,
                        });
                        if (!w) throw Error('玩家伤口结算失败');
                        woundChanges = this.diffConditionWoundState(woundBefore, this.captureConditionWoundState('player'));
                        const conditions = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                        wound = { slotId: w.def.id, slotName: w.def.name, cut: w.cut, blunt: w.blunt,
                            bleed: w.bleed, infection: w.infection, pain: w.pain, healed: w.healed, conditions };
                        exchange.attackerConditionsApplied = this.applyCombatAttackerConditions(
                            value.actorId, modeDef.attackerConditions, draw, nowMs);
                        exchange.attackerConditionsDeferred = [];
                        syncAiActor();
                        syncPlayerActor();
                    }
                    const hit: BattleAIAttackHit = {
                        oldUsSpotted, spottedRoll, newUsSpotted, cutRoll, bluntRoll,
                        levelBeforeMultiplier: level, multiplier, multiplierReason: reason,
                        wakeForceAwake, wound, woundChanges,
                    };
                    attacks.push(hit);
                    exchange.attack = exchange.attack ?? hit;
                    if (attacks.length > 1) exchange.attacks = attacks;
                    exchange.discharge = dischargeSetter();
                };
                for (const vec of consequence.pair) {
                    const id = vec[0];
                    const mech = pairConditionMechanic(data, id);
                    if (mech === 'attack') {
                        let hit = true;
                        let chance: number | null = null;
                        let roll: number | null = null;
                        if (vec[1] === 1) {
                            const spotted = getPairSpotted();
                            if (them.asleep) {
                                const awareness = draw();
                                if (awareness > them.sleepAwareness) hit = true;
                                else if (!spotted) hit = true;
                                else {
                                    roll = draw();
                                    chance = attackHitChance({ defense: them.defense,
                                        light: tileLight + them.light - us.minLight, type: 0,
                                        range: pair.range, modeRange: modeDef.range,
                                        precip: this.weather?.bPrecip ?? false, cover: them.cover,
                                        modifier: vec[2] });
                                    hit = roll <= chance;
                                }
                            } else if (!spotted) {
                                hit = true;
                            } else {
                                roll = draw();
                                chance = attackHitChance({ defense: them.defense,
                                    light: tileLight + them.light - us.minLight, type: 0,
                                    range: pair.range, modeRange: modeDef.range,
                                    precip: this.weather?.bPrecip ?? false, cover: them.cover,
                                    modifier: vec[2] });
                                hit = roll <= chance;
                            }
                        }
                        if (hit) attackSetter();
                        exchange.pairConditions.push({ id, effect: 'attack', applied: hit,
                            ...(vec[1] === 1 ? { detail: { chance, roll, hit } } : {}) });
                    } else if (mech === 'discharge') {
                        if (!exchange.discharge) exchange.discharge = dischargeSetter();
                        exchange.pairConditions.push({ id, effect: 'discharge', applied: true,
                            detail: exchange.discharge });
                    } else if (mech === 'scatter-missile') {
                        exchange.pairConditions.push({ id, effect: 'scatter-missile', applied: true,
                            detail: { chargesUsed: 0 } });
                    } else if (mech === 'trip') {
                        const trip = this.applyTripKnockdown(value.actorId, nowMs, draw);
                        syncCover();
                        exchange.pairConditions.push({ id, effect: 'trip', applied: true, detail: trip });
                    } else if (mech === 'change-range') {
                        const def = data.conditions.get(id);
                        const delta = def?.modifiers[0] ?? (id === 138 ? -1 : 1);
                        const change = this.applyBattlePairChangeRange(battle, pair, delta);
                        syncCover();
                        exchange.pairConditions.push({ id, effect: 'change-range', applied: true, detail: change });
                    } else if (mech === 'change-range-all') {
                        const def = data.conditions.get(id);
                        const delta = def?.modifiers[0] ?? 1;
                        const changes = battle.pairs.filter((p) => p.us === value.actorId)
                            .map((p) => ({ pair: p.us + '->' + p.them,
                                ...this.applyBattlePairChangeRange(battle, p, delta) }));
                        syncCover();
                        exchange.pairConditions.push({ id, effect: 'change-range-all', applied: true, detail: changes });
                    } else if (mech === 'faction-rep') {
                        const detail = this.applyCombatFactionRepCondition(pair, id, battle, nowMs, draw);
                        syncCover();
                        exchange.pairConditions.push({ id, effect: 'faction-rep', applied: true, detail });
                    } else if (mech === 'deferred') {
                        throw Error(`配对条件 ${id} 尚未结算`);
                    } else {
                        throw Error(`配对条件 ${id} 定义缺失`);
                    }
                }
                const fatigueBefore = c.sleepDebt;
                const fatigueApplied = value.move.fatigue * us.fatigueModifier;
                c.sleepDebt = fatigueBefore + fatigueApplied;
                exchange.fatigue = { base: value.move.fatigue, modifier: us.fatigueModifier,
                    applied: fatigueApplied, sleepDebtBefore: fatigueBefore, sleepDebtAfter: c.sleepDebt };
                const usSpottedBeforePost = pair.usSpotted;
                const recomputed = usSpottedBeforePost !== true;
                const usSpottedPost = getPairSpotted();
                exchange.postCheck.usSpottedBefore = usSpottedBeforePost;
                exchange.postCheck.recomputed = recomputed;
                exchange.postCheck.usSpottedAfter = usSpottedPost;
                if (!usSpottedPost) {
                    const flatRoll = draw();
                    exchange.postCheck.flatRoll = flatRoll;
                    if (them.asleep && flatRoll / value.move.detect <= them.sleepAwareness) {
                        const fa = forceAwakePlayer();
                        exchange.postCheck.wakeForceAwake = fa;
                    }
                }
                syncCover();
                us.modeId = modeDef.id;
                us.modeType = modeDef.type;
                us.modeRange = modeDef.range;
                exchange.rolls = allRolls;
                exchange.draws = allRolls.length;
                exchange.targetAsleepAfter = them.asleep;
                exchange.pairUsSpottedAfter = pair.usSpotted;
                exchange.postCheck.usSpottedAfter = pair.usSpotted;
                exchange.finalTarget = {
                    conditions: [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id),
                    vitals: { ...this.host.vitals },
                    woundsCount: this.host.wounds.snapshot().length,
                    fatalConditions: [...this.host.conditions].filter(([, n]) => n > 0)
                        .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal),
                };
                this.syncBattlePairSight(battle);
                value.exchange = exchange;
                this.battleLastAIAttack = exchange;
                syncCover();
                const playerDead = this.host.alive === false ||
                    [...this.host.conditions].some(([id, n]) => n > 0 && data.conditions.get(id)?.fatal) ||
                    !(this.host.vitals.blood > 0);
                if (playerDead) {
                    const pre = this.playerDeathPreflight();
                    if (!pre.ok) throw Error(`玩家死亡预检失败: ${pre.reason}`);
                    const settlement = this.applyPlayerDeathSettlement(pre.value, allRolls,
                        options.fault === 'save-delete-fail');
                    value.playerDeath = settlement;
                    exchange.finalTarget = {
                        conditions: [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id),
                        vitals: { ...this.host.vitals },
                        woundsCount: this.host.wounds.snapshot().length,
                        fatalConditions: [...this.host.conditions].filter(([, n]) => n > 0)
                            .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal),
                    };
                    value.messages.push(...settlement.messages);
                }
                if (options.fault === 'unrelated-wound') {
                    const unrelated = this.host.wounds.getWound(100);
                    if (unrelated) unrelated.blunt = Math.min(1, unrelated.blunt + 0.01);
                }
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!value.outcome || !value.exchange) return '未记录 AI 攻击结果';
                const c = this.ai.creatures.find((v) => v.id === value.creatureId);
                if (!c) return 'AI 攻击者不存在';
                if (this.battleLastAIAttack !== value.exchange) return 'battleLastAIAttack 未写入';
                if (JSON.stringify(c.wounds) !== value.aiWoundsBefore)
                    return 'AI 伤口被意外修改';
                const fx = value.exchange.fatigue;
                if (c.sleepDebt !== fx.sleepDebtBefore + fx.applied)
                    return 'AI 疲劳睡眠债不一致';
                const woundsNow = JSON.stringify(this.host.wounds.snapshot());
                const directHit = Boolean(value.exchange.attack?.wound || value.exchange.attacks?.some((a) => a.wound));
                const sourcedSlots = new Set<number>();
                for (const hit of [value.exchange.attack, ...(value.exchange.attacks ?? [])]) {
                    if (!hit) continue;
                    for (const change of hit.woundChanges ?? []) sourcedSlots.add(change.slotId);
                }
                for (const app of [...value.exchange.usConditionsApplied, ...value.exchange.themConditionsApplied,
                    ...value.exchange.attackerConditionsApplied]) {
                    for (const change of app.woundEffects ?? []) sourcedSlots.add(change.slotId);
                }
                const actualChangedSlots = this.changedPlayerWoundSlots(playerWoundsBefore);
                if (actualChangedSlots.length > 0) {
                    if (!directHit && ![...value.exchange.usConditionsApplied, ...value.exchange.themConditionsApplied,
                        ...value.exchange.attackerConditionsApplied].some((a) => (a.woundEffects?.length ?? 0) > 0))
                        return 'AI 未命中却修改了玩家伤口';
                    const unsourced = actualChangedSlots.filter((id) => !sourcedSlots.has(id));
                    if (unsourced.length > 0) return `玩家伤口出现无来源变更: ${unsourced.join(',')}`;
                } else if (woundsNow !== playerWoundsBefore && !directHit) {
                    return 'AI 未命中却修改了玩家伤口';
                }
                if (woundsNow === playerWoundsBefore && sourcedSlots.size > 0)
                    return 'AI 命中或条件伤口未产生玩家伤口';
                if (value.playerDeath) {
                    if (this.host.alive !== false) return '玩家死亡后 alive 仍为 true';
                    if (!this.host.gameOver || !this.host.gameOver.active) return '玩家死亡后 GameOver 未激活';
                    if (JSON.stringify(this.battleLastPlayerDeath) !== JSON.stringify(value.playerDeath))
                        return 'battleLastPlayerDeath 未写入';
                    if (this.battle !== null) return '玩家死亡后战场未关闭';
                    if (this.battleEntry !== null) return '玩家死亡后 battleEntry 未清除';
                    if (this.blocked && this.blocked.kind === 'combat') return '玩家死亡后战斗阻断未清除';
                    if (this.host.gameOver.saveDeleted !== value.playerDeath.save.deleted)
                        return 'GameOver 存档删除记录不一致';
                    return null;
                }
                if (this.host.alive === false)
                    return '玩家在 AI 攻击中死亡，但未生成死亡结算';
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return `玩家出现致命状态(${playerFatal.join(',')})，死亡结算尚未启用`;
                const battle = this.battle;
                if (!battle) return '战场丢失';
                const pa = battle.combatants.find((a) => a.id === 'player');
                const expectedPlayerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
                if (!pa || JSON.stringify(pa.conditions) !== JSON.stringify(expectedPlayerConds) ||
                    pa.asleep !== this.asleep) return '玩家 BattleActor 未同步';
                const aa = battle.combatants.find((a) => a.id === value.actorId);
                if (!aa || JSON.stringify(aa.conditions) !== JSON.stringify(c.conditions) ||
                    aa.asleep !== c.asleep || aa.modeId !== value.modeDef.id ||
                    aa.modeType !== value.modeDef.type || aa.modeRange !== value.modeDef.range)
                    return 'AI BattleActor 未同步';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.restoreSaveRawForRollback(saveRawBefore);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: (value) => ({
                exchange: value?.exchange ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
                unsupported: value?.unsupported ?? [],
            }),
            commitReason: '提交 AI 标准基础模式攻击：玩家伤口/生命体征/条件、AI 疲劳与 Actor 同步；死亡、掉落和非致命条件延后',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        return { record: result.record, exchange: result.value?.exchange ?? null,
            playerDeath: result.value?.playerDeath ?? null };
    }

    private playerArmorTotals(): { cut: number; blunt: number; resolution: 'known' | 'unresolved' } {
        let cut = 0;
        let blunt = 0;
        for (const w of this.host.wounds.snapshot()) {
            cut += w.cutArmor;
            blunt += w.bluntArmor;
        }
        return { cut, blunt, resolution: 'known' };
    }

    private aiEquipmentArmor(c: MapCreature): { cut: number; blunt: number; resolution: 'known' | 'unresolved' } {
        const equipment = c.equipment;
        if (!equipment || c.equipmentUnresolved || c.startingTreasureUnresolved) {
            return { cut: 0, blunt: 0, resolution: 'unresolved' };
        }
        const active = new Set<number>(c.conditions);
        const byUid = new Map(equipment.inventory.items.map((it) => [it.uid, it]));
        const slotMap = new Map(equipment.inventory.slots.map(([slot, levels]) => [slot, levels]));
        for (const [slot, levels] of slotMap) {
            for (const level of levels) {
                for (const uid of level) {
                    const item = byUid.get(uid);
                    if (!item) return { cut: 0, blunt: 0, resolution: 'unresolved' };
                    if (item.slotIndex !== slot) continue;
                    for (const entry of this.host.data.items.get(item.defId)?.equipConditions ?? []) {
                        if (entry.slot !== slot) continue;
                        if (entry.condition > 0) active.add(entry.condition);
                        else if (entry.condition < 0) active.delete(-entry.condition);
                    }
                }
            }
        }
        let cut = 0;
        let blunt = 0;
        for (const id of active) {
            const def = this.host.data.conditions.get(id);
            if (!def) return { cut: 0, blunt: 0, resolution: 'unresolved' };
            for (const effect of def.effects) {
                if (effect.method !== 'ArmorWound' || effect.params.length < 3) continue;
                const cutMod = Number(effect.params[1]);
                const bluntMod = Number(effect.params[2]);
                if (!Number.isFinite(cutMod) || !Number.isFinite(bluntMod)) continue;
                cut += cutMod;
                blunt += bluntMod;
            }
        }
        return { cut, blunt, resolution: 'known' };
    }

    private aiArmorTotals(c: MapCreature): { cut: number; blunt: number; resolution: 'known' | 'unresolved' } {
        if (c.initialWoundUnresolved) return { cut: 0, blunt: 0, resolution: 'unresolved' };
        let woundCut = 0;
        let woundBlunt = 0;
        if (isAIWoundState(c.wounds)) {
            for (const slot of c.wounds.slots) {
                woundCut += slot.cutArmor;
                woundBlunt += slot.bluntArmor;
            }
        }
        const equip = this.aiEquipmentArmor(c);
        if (equip.resolution !== 'known') return { cut: 0, blunt: 0, resolution: 'unresolved' };
        return { cut: woundCut + equip.cut, blunt: woundBlunt + equip.blunt, resolution: 'known' };
    }

    private aiEquipmentEncumberance(equipment: AIEquipmentState | null): number | null {
        if (!equipment) return null;
        const byUid = new Map(equipment.inventory.items.map((item) => [item.uid, item]));
        const weightPlusContents = (uid: number): number => {
            const item = byUid.get(uid);
            if (!item) return 0;
            let total = this.host.data.items.get(item.defId)?.weight ?? 0;
            for (const childUid of item.contents) total += weightPlusContents(childUid);
            return total;
        };
        let total = 0;
        for (const [slot, levels] of equipment.inventory.slots) {
            if (slot < 100 && !SLOT_DEFS[slot]?.carried) continue;
            for (const level of levels) {
                for (const uid of level) total += weightPlusContents(uid);
            }
        }
        return total;
    }

    private syncBattlePlayerActor(actor: BattleActor): void {
        const ps = this.stats.stats;
        actor.conditions = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
        actor.asleep = this.asleep;
        actor.movesLeft = this.movesLeft;
        actor.visibility = ps.m_fVisibility;
        actor.light = ps.m_fLightLevel;
        actor.minLight = ps.fMinLightLevel;
        actor.detection = ps.m_fBaseDetectionLevel + this.detectionLevel;
        actor.defense = ps.m_fDefense;
        actor.sleepAwareness = ps.m_fSleepAwareness;
        actor.morale = this.host.morale ?? 0;
        actor.moraleHidden = 0;
        actor.attDmgMult = ps.AttDmgMult;
        actor.defDmgMult = ps.DefDmgMult;
        actor.fatigueModifier = ps.m_fFatigueModifier;
        actor.movesPerTurn = this.totalMovesPerTurn;
        const mode = this.currentAttackMode;
        actor.modeId = mode?.id ?? null;
        actor.modeType = mode?.type ?? null;
        actor.modeRange = mode?.range ?? null;
        actor.chargesLeft = mode?.chargesLeft ?? null;
        actor.equipped = mode?.itemUid != null || !!mode;
        actor.modeItemUid = mode?.itemUid ?? null;
        actor.modeMorale = mode?.morale ?? 0;
        actor.modeChargeProfiles = mode?.chargeProfileIds.length ?? 0;
        const armor = this.playerArmorTotals();
        actor.encumberance = this.encumberance;
        actor.armorCut = armor.cut;
        actor.armorBlunt = armor.blunt;
        actor.armorResolution = armor.resolution;
    }

    private syncBattleActorFromCreature(actor: BattleActor, c: MapCreature): void {
        const stats = computePlayerStats(this.host.data,
            conditionCountMap(c.conditions)).stats;
        const template = this.host.data.creatures.templates.get(c.templateId);
        actor.conditions = [...c.conditions];
        actor.asleep = c.asleep;
        actor.movesLeft = c.movesLeft;
        actor.visibility = stats.m_fVisibility;
        actor.light = stats.m_fLightLevel;
        actor.minLight = stats.fMinLightLevel;
        actor.detection = stats.m_fBaseDetectionLevel + c.detectionLevel;
        actor.defense = stats.m_fDefense;
        actor.sleepAwareness = stats.m_fSleepAwareness;
        actor.morale = this.conditionFieldTotal(c.conditions, 'm_fMorale');
        actor.moraleHidden = this.conditionFieldTotal(c.conditions, 'm_fMoraleHidden');
        const aiEquipment = c.equipment && !c.equipmentUnresolved && !c.startingTreasureUnresolved ? c.equipment : null;
        const aiMode = aiEquipment?.equippedAttackMode ?? null;
        if (aiMode) {
            actor.modeId = aiMode.modeId;
            actor.modeType = aiMode.type;
            actor.modeRange = aiMode.range;
            actor.modeItemUid = aiMode.itemUid;
            actor.equipped = true;
            actor.chargesLeft = aiEquipmentModeChargesLeft(this.host.data, aiEquipment!, aiMode);
            actor.modeMorale = aiMode.morale;
            actor.modeChargeProfiles = aiMode.chargeProfileIds.length;
        }
        const aiArmor = this.aiArmorTotals(c);
        actor.encumberance = this.aiEquipmentEncumberance(aiEquipment);
        actor.armorCut = aiArmor.cut;
        actor.armorBlunt = aiArmor.blunt;
        actor.armorResolution = aiArmor.resolution;
        actor.attDmgMult = stats.AttDmgMult;
        actor.defDmgMult = stats.DefDmgMult;
        actor.fatigueModifier = stats.m_fFatigueModifier;
        actor.movesPerTurn = (template?.movesPerTurn ?? c.movesLeft) + stats.fMovesPerTurnModifier;
    }

    // AS3 CombatPair.UsSpotted/ThemSpotted getters re-check CanSeeCreature
    // whenever the cached flag is still false; once true it stays until an
    // explicit ResetUsSpotted (condition 470). Keep previews read-only and
    // write the recomputed flags only inside rollback-covered settlement.
    private actorCanSeeActor(observerId: string, targetId: string, ignoreJustMoved = false): boolean {
        if (observerId === targetId) return true;
        const data = this.host.data;
        const tile = this.currentHex;
        const obsCreature = this.ai.creatures.find((c) => `ai:${c.id}` === observerId);
        const tgtCreature = this.ai.creatures.find((c) => `ai:${c.id}` === targetId);
        const targetTile = tgtCreature ? this.grid.getTile(tgtCreature.col, tgtCreature.row) : tile;
        const transient = new Set([98, 737, 738, 739]);
        const playerConds = [...this.host.conditions].filter(([, n]) => n > 0).map(([id]) => id);
        const playerStats = ignoreJustMoved && playerConds.some((id) => transient.has(id))
            ? computePlayerStats(data, conditionCountMap(playerConds.filter((id) => !transient.has(id)))).stats
            : this.stats.stats;
        const observer = observerId === 'player'
            ? { asleep: this.asleep,
                detection: playerStats.m_fBaseDetectionLevel + this.detectionLevel,
                minLight: playerStats.fMinLightLevel }
            : obsCreature ? (() => {
                const conds = ignoreJustMoved ? obsCreature.conditions.filter((id) => !transient.has(id)) : obsCreature.conditions;
                const st = computePlayerStats(data, conditionCountMap(conds)).stats;
                return { asleep: obsCreature.asleep,
                    detection: st.m_fBaseDetectionLevel + obsCreature.detectionLevel,
                    minLight: st.fMinLightLevel };
            })() : null;
        const target = targetId === 'player'
            ? { visibility: playerStats.m_fVisibility, light: playerStats.m_fLightLevel, tile }
            : tgtCreature ? (() => {
                const conds = ignoreJustMoved ? tgtCreature.conditions.filter((id) => !transient.has(id)) : tgtCreature.conditions;
                const st = computePlayerStats(data, conditionCountMap(conds)).stats;
                return { visibility: st.m_fVisibility, light: st.m_fLightLevel, tile: targetTile };
            })() : null;
        if (!observer || !target) return false;
        return canDetect(observer, target, this.timeOfDay);
    }

    private effectivePairSight(battle: BattleState, pair: BattleState['pairs'][number], ignoreJustMoved = false): {
        usSpotted: boolean; themSpotted: boolean;
    } {
        const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
        const usKnown = pair.usSpotted === true || inverse?.themSpotted === true;
        const themKnown = pair.themSpotted === true || inverse?.usSpotted === true;
        return {
            usSpotted: usKnown ? true : this.actorCanSeeActor(pair.them, pair.us, ignoreJustMoved),
            themSpotted: themKnown ? true : this.actorCanSeeActor(pair.us, pair.them, ignoreJustMoved),
        };
    }

    private cloneBattleWithEffectiveSight(battle: BattleState): BattleState {
        const pairs = battle.pairs.map((pair) => ({ ...pair, ...this.effectivePairSight(battle, pair) }));
        return { ...battle, pairs };
    }

    private syncBattlePairSight(battle: BattleState): void {
        for (const pair of battle.pairs) {
            const sight = this.effectivePairSight(battle, pair, true);
            pair.usSpotted = sight.usSpotted;
            pair.themSpotted = sight.themSpotted;
            const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
            if (inverse) {
                inverse.usSpotted = sight.themSpotted;
                inverse.themSpotted = sight.usSpotted;
            }
        }
    }

    resetUsSpottedForActor(actorId: string): void {
        const battle = this.battle;
        if (!battle) return;
        for (const pair of battle.pairs.filter((p) => p.us === actorId)) {
            const seen = this.actorCanSeeActor(pair.them, pair.us);
            pair.usSpotted = seen;
            const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
            if (inverse) inverse.themSpotted = seen;
        }
    }

    private updateAICombatConditions(c: MapCreature, nowMs: number, rng: () => number): {
        removed: number[]; added: number[]; draws: number;
    } {
        return processAITimedConditions(this.host.data, c, nowMs, rng);
    }

    private aiCombatantEndTurn(c: MapCreature, hours: number, rng: () => number, nowMs: number): {
        conditionUpdate: { removed: number[]; added: number[]; draws: number };
        wounds: { bloodLoss: number; immuneLoss: number; healed: number[] };
        foodDebtBefore: number; waterDebtBefore: number; sleepDebtBefore: number;
        bloodBefore: number; immuneBefore: number; unsupported: string[];
    } {
        const unsupported: string[] = [];
        const encumberance = this.aiEquipmentEncumberance(c.equipment);
        const ctx = new AIWoundContext(this.host.data, c, {
            nowMs: () => nowMs,
            encumberance: () => encumberance,
            onUnsupported: (text) => unsupported.push(text),
        });
        const conditionUpdate = this.updateAICombatConditions(c, nowMs, rng);
        if (c.conditions.includes(106)) removeAICondition(this.host.data, c, 106, { nowMs, rng });
        const foodDebtBefore = c.foodDebt;
        const waterDebtBefore = c.waterDebt;
        const sleepDebtBefore = c.sleepDebt;
        const bloodBefore = c.vitals.blood;
        const immuneBefore = c.vitals.immune;
        const wounds = ctx.endTurn(hours, rng, nowMs);
        const stats = computePlayerStats(this.host.data,
            conditionCountMap(c.conditions)).stats;
        if (stats.fFoodConsumptionRate > 0) c.foodDebt += hours * stats.fFoodConsumptionRate;
        if (stats.fWaterConsumptionRate > 0) c.waterDebt += hours * stats.fWaterConsumptionRate;
        if (c.asleep) {
            c.hoursSlept += hours;
            c.sleepDebt = c.sleepDebt * (7 - c.hoursSlept * stats.fSleepQuality) / 7;
            if (c.sleepDebt <= 0) {
                c.sleepDebt = 0;
                setAIAsleep(c, this.host.data, false, { nowMs, rng });
            }
        } else {
            if (c.sleepDebt <= 0) c.sleepDebt = 0;
            c.sleepDebt += hours;
            c.hoursSlept = 0;
        }
        const afterSleepStats = computePlayerStats(this.host.data, conditionCountMap(c.conditions)).stats;
        if (c.movesLeft < 0) c.movesLeft = 0;
        c.detectionLevel = 0.25;
        if (c.vitals.blood < 1) {
            let factor = 10 - 10 * (1 - (1 - c.vitals.blood));
            if (factor < 1) factor = 1;
            c.vitals.blood += hours * afterSleepStats.m_fBloodRestoreRate * factor;
        }
        if (c.vitals.immune < 1) c.vitals.immune += hours * afterSleepStats.m_fImmuneRestoreRate;
        if (c.vitals.blood > 1) c.vitals.blood = 1;
        if (c.vitals.immune > 1) c.vitals.immune = 1;
        if (c.foodDebt < 0) c.foodDebt = 0;
        if (c.waterDebt < 0) c.waterDebt = 0;
        updateAIStatus(this.host.data, c, encumberance, { nowMs, rng });
        c.lastFailTimer--;
        return { conditionUpdate, wounds, foodDebtBefore, waterDebtBefore, sleepDebtBefore,
            bloodBefore, immuneBefore, unsupported };
    }

    // Post-combat EndDMTurn subset (GUIInventory.ConfirmResponse TYPE_COMBAT ->
    // PlayState.EndDMTurn(HOURS_PER_COMBAT_TURN,true,true)). EncounterCheck /
    // NextEncounter / RestockShops / AI exposure and equipment degradation are
    // deliberately left out or refused while unresolved.
    runCombatTransactionEndDMTurn(rolls: RollInput = [],
        options: { fault?: string; suppressRecord?: boolean;
            allowWithoutBattle?: boolean; skipEncounterCheck?: boolean;
            managedCombatQueue?: boolean } = {}): {
        record: CombatTransactionRecord;
        summary: {
            hours: number; dateBefore: DateParts; dateAfter: DateParts; turnsBefore: number; turnsAfter: number;
            playerSleepDebtBefore: number; playerSleepDebtAfter: number;
            aiConditionUpdate: { removed: number[]; added: number[]; draws: number } | null;
            aiWounds: { bloodLoss: number; immuneLoss: number; healed: number[] } | null;
            roundsBefore: number | null; roundsAfter: number | null;
            rolls: number[];
            playerDeath?: BattlePlayerDeathSettlement | null;
            aiDeath?: BattleAIDeathSettlement | null;
        } | null;
        playerDeath: BattlePlayerDeathSettlement | null;
        aiDeath: BattleAIDeathSettlement | null;
    } {
        const hours = 0.01;
        const rng = makeRollRng(rolls);
        const snapshot = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const unsupportedBefore = this.unsupported.length;
        const messagesBefore = this.messages.length;
        const coreBefore = this.combatCoreFingerprint();
        type EndDmValue = {
            summary: {
                hours: number; dateBefore: DateParts; dateAfter: DateParts; turnsBefore: number; turnsAfter: number;
                playerSleepDebtBefore: number; playerSleepDebtAfter: number;
                aiConditionUpdate: { removed: number[]; added: number[]; draws: number } | null;
                aiWounds: { bloodLoss: number; immuneLoss: number; healed: number[] } | null;
                roundsBefore: number | null; roundsAfter: number | null; rolls: number[];
                playerDeath?: BattlePlayerDeathSettlement | null;
                aiDeath?: BattleAIDeathSettlement | null;
            };
            playerDeath: BattlePlayerDeathSettlement | null;
            aiDeath: BattleAIDeathSettlement | null;
        };
        const result = runCombatTransaction<EndDmValue>({
            kind: 'battle-turn', action: 'end-dm-turn:combat', rng,
            capture: () => this.combatCoreFingerprint(),
            allowStateChange: true,
            preflight: () => {
                if (!this.battle && !options.allowWithoutBattle)
                    return { ok: false, reason: '战场尚未创建，不能执行战斗回合 EndDMTurn' };
                if (this.host.alive === false) return { ok: false, reason: '角色已死亡，不能执行战斗回合 EndDMTurn' };
                if (this.asleep) return { ok: false, reason: '玩家睡眠中的战斗回合结算尚未启用' };
                const data = this.host.data;
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return { ok: false, reason: `玩家已处于致命状态(${playerFatal.join(',')})，死亡结算尚未启用` };
                const battle = this.battle;
                if (!battle) {
                    return { ok: true, value: { summary: {
                        hours, dateBefore: { ...this.host.date }, dateAfter: { ...this.host.date },
                        turnsBefore: this.turns, turnsAfter: this.turns,
                        playerSleepDebtBefore: this.sleepDebt, playerSleepDebtAfter: this.sleepDebt,
                        aiConditionUpdate: null, aiWounds: null,
                        roundsBefore: null, roundsAfter: null, rolls: [],
                    }, playerDeath: null, aiDeath: null } };
                }
                const pair = battle.pairs.find((p) => p.us === 'player');
                const them = pair ? battle.combatants.find((a) => a.id === pair.them) : null;
                if (!pair || !them) return { ok: false, reason: '玩家战场配对或目标不存在' };
                const c = this.ai.creatures.find((v) => `ai:${v.id}` === pair.them);
                if (!c || them.creatureId !== c.id) return { ok: false, reason: '目标不是真实同格 AI 生物' };
                if (c.initialWoundUnresolved)
                    return { ok: false, reason: '目标 AI 的初始伤口尚未结算，禁止战斗回合推进' };
                if (c.wounds != null && !isAIWoundState(c.wounds))
                    return { ok: false, reason: '目标 AI 伤口状态不是版本化结构' };
                if (isAIWoundState(c.wounds) && c.wounds.slots.some((s) => s.cutArmor > 0 || s.bluntArmor > 0))
                    return { ok: false, reason: '目标护甲减伤/装备耐久分支尚未结算' };
                const equipIssue = checkSettledBlankEquipment(data, c.templateId);
                if (equipIssue) return { ok: false, reason: equipIssue };
                const fatal = c.conditions.filter((id) => data.conditions.get(id)?.fatal);
                if (fatal.length > 0)
                    return { ok: false, reason: `目标已处于致命状态(${fatal.join(',')})，死亡结算尚未启用` };
                if (!(c.vitals.blood > 0))
                    return { ok: false, reason: '目标生命体征异常，死亡结算尚未启用' };
                const timedIssue = validateAITimedConditions(data, c);
                if (timedIssue) return { ok: false, reason: timedIssue };
                return { ok: true, value: { summary: {
                    hours, dateBefore: { ...this.host.date }, dateAfter: { ...this.host.date },
                    turnsBefore: this.turns, turnsAfter: this.turns,
                    playerSleepDebtBefore: this.sleepDebt, playerSleepDebtAfter: this.sleepDebt,
                    aiConditionUpdate: null, aiWounds: null,
                    roundsBefore: battle.roundsResolved, roundsAfter: battle.roundsResolved,
                    rolls: [],
                }, playerDeath: null, aiDeath: null } };
            },
            apply: (value, txRng) => {
                const allRolls: number[] = [];
                const draw = () => { const v = txRng(); allRolls.push(v); return v; };
                const battle = this.battle;
                const pair = battle?.pairs.find((p) => p.us === 'player') ?? null;
                const c = pair ? this.ai.creatures.find((v) => `ai:${v.id}` === pair.them) ?? null : null;
                const dateBefore = { ...this.host.date };
                const turnsBefore = this.turns;
                const roundsBefore = battle ? battle.roundsResolved : null;
                const playerSleepDebtBefore = this.sleepDebt;
                const oldDay = this.host.date.day;
                this.advanceDate(hours);
                this.updateDate(draw);
                this.centerCameraOnHex(this.currentHex);
                this.playerEndTurn(hours, this.weather, draw, { inBattle: true });
                const playerDeadNow = this.host.alive === false ||
                    [...this.host.conditions].some(([id, n]) => n > 0 && this.host.data.conditions.get(id)?.fatal) ||
                    !(this.host.vitals.blood > 0);
                let aiResult: ReturnType<WorldSession['aiCombatantEndTurn']> | null = null;
                if (playerDeadNow) {
                    const pre = this.playerDeathPreflight();
                    if (!pre.ok) throw Error(`玩家死亡预检失败: ${pre.reason}`);
                    value.playerDeath = this.applyPlayerDeathSettlement(pre.value, allRolls,
                        options.fault === 'save-delete-fail');
                } else {
                    const playerActor = battle?.combatants.find((a) => a.id === 'player');
                    if (playerActor) this.syncBattlePlayerActor(playerActor);
                    const nowMs = this.host.gameNowMs?.() ?? 0;
                    aiResult = battle && c ? this.aiCombatantEndTurn(c, hours, draw, nowMs) : null;
                    for (const text of aiResult?.unsupported ?? []) {
                        if (!this.unsupported.includes(text)) this.unsupported.push(text);
                    }
                    const aiActor = battle && c ? battle.combatants.find((a) => a.id === `ai:${c.id}`) : null;
                    if (aiActor && c) this.syncBattleActorFromCreature(aiActor, c);
                    if (battle) this.syncBattlePairSight(battle);
                    const aiDeadNow = !!c && (c.conditions.some((id) => this.host.data.conditions.get(id)?.fatal) ||
                        !(c.vitals.blood > 0));
                    if (aiDeadNow) {
                        const pre = this.aiDeathPreflight(c!.id);
                        if (!pre.ok) throw Error(`AI 死亡预检失败: ${pre.reason}`);
                        value.aiDeath = this.applyAIDeathSettlement(pre.value, draw,
                            options.fault === 'drop-fail' ? 'drop-fail' : undefined);
                    } else if (battle) {
                        battle.roundsResolved += 1;
                    }
                }
                this.host.onEndDMTurnTimeDegrade?.(draw);
                this.ai.decayScent(hours, this.weather?.bPrecip ?? false);
                if (oldDay !== this.host.date.day && !this.hasCondition(COND_RESTOCK)) {
                    const restock = this.restockShops(draw);
                    this.queueConditionAdd(COND_RESTOCK, draw);
                    this.recomputeStats();
                    if (!restock.ok) {
                        this.emit(`商店补货失败: ${restock.reason ?? '未知错误'}，已完整回滚。`, COLORS.bad);
                        this.noteOnce(`商店补货(RestockShops)失败并回滚: ${restock.reason ?? '未知错误'}`);
                    }
                }
                this.turns += 1;
                if (!value.playerDeath && this.host.alive !== false && !options.skipEncounterCheck) {
                    const outcome = this.encounterCheck(this.currentHex, false, true, draw);
                    if (outcome.contactFailure)
                        throw Error(`战斗后遭遇未结算: ${outcome.reason ?? '未知原因'}`);
                    if (this.battle && !options.managedCombatQueue) {
                        // DM.NextEncounter applies combat 236 while the battle is
                        // already open; consume the transient entry once.
                        const lastId = this.combatEncounterQueue[this.combatEncounterQueue.length - 1];
                        if (lastId === 236) this.combatEncounterQueue.pop();
                    }
                }
                value.summary = {
                    hours, dateBefore, dateAfter: { ...this.host.date },
                    turnsBefore, turnsAfter: this.turns,
                    playerSleepDebtBefore, playerSleepDebtAfter: this.sleepDebt,
                    aiConditionUpdate: aiResult?.conditionUpdate ?? null, aiWounds: aiResult?.wounds ?? null,
                    roundsBefore, roundsAfter: this.battle ? this.battle.roundsResolved : null, rolls: allRolls,
                    ...(value.playerDeath ? { playerDeath: value.playerDeath } : {}),
                    ...(value.aiDeath ? { aiDeath: value.aiDeath } : {}),
                };
                if (options.fault === 'apply-throw') throw Error('审计 apply 异常');
            },
            validate: (value) => {
                if (options.fault === 'validate-fail') return '审计校验失败';
                if (!value.summary) return '未记录战斗回合 EndDMTurn 结果';
                if (value.playerDeath) {
                    if (this.host.alive !== false) return '玩家死亡后 alive 仍为 true';
                    if (!this.host.gameOver || !this.host.gameOver.active) return '玩家死亡后 GameOver 未激活';
                    if (JSON.stringify(this.battleLastPlayerDeath) !== JSON.stringify(value.playerDeath))
                        return 'battleLastPlayerDeath 未写入';
                    if (this.battle !== null) return '玩家死亡后战场未关闭';
                    if (this.battleEntry !== null) return '玩家死亡后 battleEntry 未清除';
                    if (this.blocked && this.blocked.kind === 'combat') return '玩家死亡后战斗阻断未清除';
                    if (this.turns !== value.summary.turnsBefore + 1) return '回合数未推进';
                    if (value.summary.roundsAfter !== null) return '玩家死亡后不得记录战斗回合推进';
                    return null;
                }
                if (value.aiDeath) {
                    if (JSON.stringify(this.battleLastAIDeath) !== JSON.stringify(value.aiDeath))
                        return 'battleLastAIDeath 未写入';
                    if (this.ai.creatures.some((v) => v.id === value.aiDeath!.creatureId))
                        return 'AI 死亡后仍在地图 CreatureWorld';
                    if (this.battle !== null) return 'AI 死亡后战场未关闭';
                    if (this.battleEntry !== null) return 'AI 死亡后 battleEntry 未清除';
                    if (this.turns !== value.summary.turnsBefore + 1) return '回合数未推进';
                    if (value.summary.roundsAfter !== null) return 'AI 死亡后不得记录战斗回合推进';
                    return null;
                }
                if (this.host.alive === false) return '玩家在战斗回合中死亡，但未生成死亡结算';
                const playerFatal = [...this.host.conditions].filter(([, n]) => n > 0)
                    .map(([id]) => id).filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (playerFatal.length > 0)
                    return `玩家出现致命状态(${playerFatal.join(',')})，死亡结算尚未启用`;
                if (this.turns !== value.summary.turnsBefore + 1) return '回合数未推进';
                if (!this.battle) {
                    if (value.summary.roundsBefore !== null || value.summary.roundsAfter !== null)
                        return '无战场时 EndDMTurn 不得记录战斗回合推进';
                    return null;
                }
                if (this.battle.roundsResolved !== (value.summary.roundsBefore ?? -1) + 1)
                    return 'battle.roundsResolved 未推进';
                const pair = this.battle.pairs.find((p) => p.us === 'player');
                const c = pair ? this.ai.creatures.find((v) => `ai:${v.id}` === pair.them) : null;
                if (!pair || !c) return '目标 AI 不存在';
                const fatal = c.conditions.filter((id) => this.host.data.conditions.get(id)?.fatal);
                if (fatal.length > 0)
                    return `目标出现致命状态(${fatal.join(',')})，死亡结算尚未启用`;
                if (!(c.vitals.blood > 0)) return '目标生命体征归零，死亡结算尚未启用';
                const them = this.battle.combatants.find((a) => a.id === pair.them);
                if (!them || JSON.stringify(them.conditions) !== JSON.stringify(c.conditions) ||
                    them.asleep !== c.asleep) return '目标 BattleActor 未同步';
                return null;
            },
            restore: () => {
                this.restoreCombatWorldSnapshot(snapshot);
                this.restoreSaveRawForRollback(saveRawBefore);
                if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
                if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            },
            detail: (value) => ({
                summary: value?.summary ?? null,
                coreUnchanged: this.combatCoreFingerprint() === coreBefore,
            }),
            commitReason: '提交战斗回合 EndDMTurn：0.01h 时间/天气/可见性、玩家与 AI EndTurn 子集、AI 定时条件/伤口、死亡/掉落、地面时间磨损与气味衰减、战斗后 EncounterCheck 遭遇分流与 236 队列去重消费',
        });
        if (!options.suppressRecord) this.recordCombatTransaction(result.record);
        if (!options.suppressRecord && result.record.status === 'committed') {
            for (const msg of [...(result.value?.aiDeath?.messages ?? []),
                ...(result.value?.playerDeath?.messages ?? [])]) {
                this.emit(msg.text, msg.color ?? COLORS.default);
            }
        }
        return { record: result.record, summary: result.value?.summary ?? null,
            playerDeath: result.value?.playerDeath ?? null, aiDeath: result.value?.aiDeath ?? null };
    }

    battleOptions(creatureId: number): MoveFilter[] {
        const battle = this.battle;
        if (!battle) return [];
        const effective = this.cloneBattleWithEffectiveSight(battle);
        const pair = effective.pairs.find((p) => p.us === 'player' && p.them === `ai:${creatureId}`);
        if (!pair) return [];
        // Never consume the live random stream on a UI refresh; only fChance=1
        // moves can be labeled available. Random-availability moves stay unknown.
        return previewBattleMoves(effective, pair, this.host.data.battleMoves);
    }

    tryBattleMove(creatureId: number, moveId: string): { ok: false; reason: string } {
        const c = this.ai.creatures.find((v) => v.id === creatureId);
        const move = this.host.data.battleMoves.find((m) => m.id === moveId);
        const reason = this.blocked && this.blocked.kind !== 'combat' ? '当前为其他未结算世界事件' :
            !c ? '生物已不存在' : !move ? '战斗行动 XML 未定义' :
            !this.battle ? '战场尚未创建：玩家和目标尚未同格' :
            c.equipmentUnresolved ? '敌人初始 treasure、装备/护甲与 EquipBestWeapon 未可靠实例化' :
            '该行动的 AI、伤口、死亡/掉落和战斗回合结算尚未验证';
        if (c) {
            this.battleLastAttempt = { creatureId: c.id, templateId: c.templateId, action: moveId,
                at: { x: c.col, y: c.row }, reason };
            this.noteOnce(`战斗回合原子阻断: creature #${c.id} 模板 ${c.templateId} 动作 ${moveId} @${c.col},${c.row}: ${reason}`);
        }
        return { ok: false, reason };
    }

    // Encounter.HandleScavengeResponse creature alert (lines 592-619):
    // redirect eligible AIs in rings 0-4 home to the player hex, else CreateTension.
    alertScavengeCreatures(rng: () => number = Math.random): { redirected: number[]; created: number } {
        const redirected = this.ai.alertScavenge(this.currentHex).map((c) => c.id);
        if (redirected.length > 0) return { redirected, created: 0 };
        const created = this.createTensionNow(rng);
        return { redirected: [], created };
    }

    createTensionNow(rng: () => number = Math.random): number {
        if (this.blocked || this.host.alive === false) return 0;
        const created = this.ai.createTension(this.visibleTiles, rng);
        if (created.length) {
            this.lastTensionMs = this.monotonicNow();
            this.lastRewardMs -= DM_REWARD_PENALTY_MS * created.length;
            this.mapVersion++;
            this.noteOnce('CreateTension 生成生物的装备/营地/战斗初始化未实现；仅保留地图生物状态');
            const onPlayer = created.find((c) => c.col === this.currentHex.col && c.row === this.currentHex.row);
            if (onPlayer) this.blockCreature({ kind: 'combat', creatureId: onPlayer.id, templateId: onPlayer.templateId,
                at: { x: onPlayer.col, y: onPlayer.row }, reason: '生成在玩家当前格，战斗/遭遇未结算',
                encounterIds: this.host.data.creatures.templates.get(onPlayer.templateId)?.encounterIds ?? [] });
        }
        return created.length;
    }

    canSeeCreature(c: MapCreature): boolean {
        const tile = this.grid.getTile(c.col, c.row);
        if (!tile) return false;
        return this.playerCanSeeCreatureAt(c.conditions, tile);
    }

    private aiSeesPlayer(c: MapCreature): boolean {
        const stats = computePlayerStats(this.host.data,
            conditionCountMap(c.conditions)).stats;
        return canDetect({ asleep: c.asleep, detection: stats.m_fBaseDetectionLevel + c.detectionLevel,
            minLight: stats.fMinLightLevel }, { tile: this.currentHex,
            visibility: this.stats.stats.m_fVisibility, light: this.stats.stats.m_fLightLevel }, this.timeOfDay);
    }

    private playerCanSeeCreatureAt(conditions: number[], tile: HexTile): boolean {
        const stats = computePlayerStats(this.host.data, conditionCountMap(conditions)).stats;
        return canDetect({ asleep: this.asleep, detection: this.stats.stats.m_fBaseDetectionLevel + this.detectionLevel,
            minLight: this.stats.stats.fMinLightLevel },
            { visibility: stats.m_fVisibility, light: stats.m_fLightLevel, tile }, this.timeOfDay);
    }

    get totalMovesPerTurn(): number {
        return Math.max(1, this.movesPerTurn + this.stats.stats.fMovesPerTurnModifier);
    }

    get derivedStats(): Record<string, number> {
        const s = this.stats.stats;
        const precip = this.weather?.bPrecip ?? false;
        const wet = 15 + s.WetTempAdjustMod;
        return {
            fAdjMinSafeTemp: s.fMinSafeTemp + (precip ? wet : 0),
            fAdjMaxSafeTemp: s.fMaxSafeTemp + (precip ? wet : 0),
            fAdjBodyInsulation: Math.max(s.fBodyInsulation, 0),
        };
    }

    hasCondition(id: number): boolean {
        return (this.host.conditions.get(id) ?? 0) > 0;
    }

    // Called by EncounterEngine when conditions change externally (test hook).
    onExternalConditionsChanged(): void {
        const before = this.visionSignature();
        this.recomputeStats();
        if (!this.inVisibility && before !== this.visionSignature()) this.updateVisibility(this.currentHex);
    }

    private visionSignature(): string {
        const s = this.stats.stats;
        return `${s.nVisionRange}|${s.fMinLightLevel}|${s.m_fLightLevel}`;
    }

    // RandomizeEncounters: me_ triggers get random locations; then condition 337/373.
    private randomizeEncounters(): void {
        const candidates = this.grid.tiles.filter(
            (t) => !(t.col > 50 && t.row > 180) && [10, 12, 16].includes(t.code + 1) && t !== this.currentHex,
        );
        for (const trigger of this.remainingTriggers) {
            if (!trigger.name.includes('me_')) continue;
            if (candidates.length === 0) {
                this.noteOnce('RandomizeEncounters: 可放置 me_ 触发器的地块为空');
                break;
            }
            const index = Math.floor(Math.random() * candidates.length);
            const tile = candidates[index];
            trigger.area = { x: tile.col, y: tile.row, radius: 0 };
            trigger.locBased = true;
            this.randTriggerAreas.push({ id: trigger.id, name: trigger.name, x: tile.col, y: tile.row });
            candidates.splice(index, 1);
        }
        if (this.hasCondition(337) || this.hasCondition(373)) return;
        const condId = [337, 373][Math.floor(Math.random() * 2)];
        this.rawAdd(condId);
        this.recomputeStats();
    }

    conditionsSatisfied(enc: { price: number; preconditions: number[] }): boolean {
        return conditionsSatisfiedBy(enc, this.host.conditions, this.host.money);
    }

    private worldEncounterQueueKind(id: number): 'story' | 'scavenge' | 'combat' | 'ai-exclusive' | 'unsupported' {
        const enc = this.host.data.encounters.get(id);
        if (!enc) return 'unsupported';
        if (enc.type === 1) return 'scavenge';
        if (enc.type === 2) return 'combat';
        if (enc.type !== 0) return 'unsupported';
        if (isAIExclusiveEncounter(this.host.data, id)) return 'ai-exclusive';
        return this.host.worldEncounterIssue && this.host.worldEncounterIssue(id) != null
            ? 'unsupported' : 'story';
    }

    private encounterQueueSnapshot(): EncounterQueueSnapshot {
        return {
            pendingWorldEncounter: this.pendingWorldEncounter ? {
                encounterIds: [...this.pendingWorldEncounter.encounterIds],
                triggerIds: [...this.pendingWorldEncounter.triggerIds],
                triggerNames: [...this.pendingWorldEncounter.triggerNames],
                name: this.pendingWorldEncounter.name,
                currentId: this.pendingWorldEncounter.currentId,
            } : null,
            pendingEncounters: [...this.pendingEncounters],
            combatEncounterQueue: [...this.combatEncounterQueue],
            blocked: this.blocked ? JSON.parse(JSON.stringify(this.blocked)) as unknown : null,
            remainingTriggerIds: this.remainingTriggers.map((t) => t.id),
            consumedTriggers: [...this.host.consumedTriggers],
        };
    }

    private setSkippedEncounterAudit(reason: string): void {
        const snap = this.encounterQueueSnapshot();
        this.lastTriggerScreening = null;
        this.lastEncounterQueueAudit = {
            outcome: 'skipped', reason,
            triggerIds: [], encounterIds: [],
            uniqueMatchedTriggerIds: [], uniqueConsumedTriggerIds: [],
            queueKinds: [], before: snap, after: snap,
            rollback: null, tension: { checked: false, elapsedMs: null, created: false },
        };
    }

    private triggerQueueKinds(ids: number[]): EncounterQueueKindAudit[] {
        return ids.map((id) => {
            const kind = this.worldEncounterQueueKind(id);
            let issue: string | null = null;
            if (kind === 'scavenge') issue = `遭遇 #${id} 类型 1（搜寻）尚未接入世界遭遇队列`;
            else if (kind === 'combat') issue = `遭遇 #${id} 类型 2（战斗）尚未接入世界遭遇队列`;
            else if (kind === 'unsupported')
                issue = this.host.worldEncounterIssue ? this.host.worldEncounterIssue(id) : `世界遭遇 #${id} 尚未移植`;
            else issue = this.host.worldEncounterIssue ? this.host.worldEncounterIssue(id) : null;
            return { encounterId: id, kind, supported: issue == null, issue };
        });
    }

    // EncounterTrigger.Triggered for every remaining trigger + DM.EncounterCheck.
    encounterCheck(hex: HexTile, creatures = false, _dailyRestock = true,
        rng: () => number = Math.random, options: { skipWorldTriggers?: boolean } = {}): EncounterCheckOutcome {
        if (!hex) return { contactFailure: false };
        if (this.pendingWorldEncounter) {
            this.setSkippedEncounterAudit('pending-world-encounter');
            return { contactFailure: false };
        }
        if (this.host.alive === false) {
            this.setSkippedEncounterAudit('player-dead');
            return { contactFailure: false };
        }
        const triggerRng = rng;
        if (this.battle) {
            // DM.EncounterCheck: when a battle is still active and the tail of
            // the encounter queue is not TYPE_COMBAT, append encounter 236.
            const lastId = this.combatEncounterQueue[this.combatEncounterQueue.length - 1];
            const lastType = lastId != null ? this.host.data.encounters.get(lastId)?.type : undefined;
            if (lastType !== 2) this.combatEncounterQueue.push(236);
            this.setSkippedEncounterAudit('battle-active');
            return { contactFailure: false };
        }
        let nonCombatExclusive: { creatureId: number; templateId: number; encounterId: number; reason: string } | null = null;
        if (hex === this.currentHex) {
            const occupants = this.ai.at(hex);
            const active = occupants.filter((c) => !c.conditions.includes(500) && !c.asleep);
            // DM.EncounterCheck loops all sorted occupants for AI-exclusive
            // encounters regardless of sleep/condition 500; only battle creation
            // requires an active occupant.
            const exclusive = occupants.length > 0 ? this.findNaturalExclusiveEncounter(occupants) : null;
            const exclusiveIssue = exclusive
                ? (this.host.worldEncounterIssue ? this.host.worldEncounterIssue(exclusive.encounterId) : `世界遭遇 #${exclusive.encounterId} 尚未移植`)
                : null;
            if (exclusive && exclusiveIssue != null) {
                this.setSkippedEncounterAudit('same-hex-contact');
                const enc = this.host.data.encounters.get(exclusive.encounterId);
                this.pendingEncounters = [exclusive.encounterId];
                this.blocked = {
                    kind: 'encounter', creatureId: exclusive.creatureId, templateId: exclusive.templateId,
                    reason: exclusive.reason, encounterId: exclusive.encounterId,
                    encounterIds: [exclusive.encounterId], triggerIds: [], triggerNames: [],
                    name: enc?.name ?? '',
                };
                this.emit(`未实现: 生物专属遭遇 #${exclusive.encounterId}（${enc?.name ?? ''}）已触发，世界在地图内停止结算。`, COLORS.bad);
                return { contactFailure: true, reason: exclusive.reason,
                    creatureId: exclusive.creatureId, templateId: exclusive.templateId,
                    encounterId: exclusive.encounterId };
            }
            if (active.length > 0) {
                this.setSkippedEncounterAudit('same-hex-contact');
                const equipment = this.ensureNaturalAIEquipment(occupants, rng);
                if (!equipment.ok) {
                    const c = occupants.find((v) => v.id === equipment.creatureId) ?? occupants[0];
                    const def = this.host.data.creatures.templates.get(c.templateId);
                    this.blocked = {
                        kind: 'combat', creatureId: c.id, templateId: c.templateId,
                        reason: `AI 初始 treasure、装备与 EquipBestWeapon 未能实例化: ${equipment.reason}`,
                        encounterId: def?.encounterIds[0] ?? 0, encounterIds: [...(def?.encounterIds ?? [])],
                        triggerIds: [], triggerNames: [], name: def?.namePublic || def?.namePrivate || String(c.templateId),
                    };
                    this.emit(`未实现: 与 ${def?.namePublic || def?.namePrivate || String(c.templateId)} 的接触因 AI 装备未就绪而阻断。`, COLORS.bad);
                    return { contactFailure: true,
                        reason: `AI 初始 treasure、装备与 EquipBestWeapon 未能实例化: ${equipment.reason}`,
                        creatureId: c.id, templateId: c.templateId,
                        encounterId: def?.encounterIds[0] ?? 0 };
                }
                const created = this.createBattleAtCurrentHex(rng);
                if (created) {
                    const capability = this.battleExchangeCapabilityIssue(created);
                    if (capability) {
                        const actors = created.combatants.map((a) => a.id).join(', ');
                        const reason = `同格接触无法由当前正式战斗响应处理：目标格 (${hex.col},${hex.row}) 参与者 [${actors}]；${capability}`;
                        this.battle = null;
                        this.battleEntry = null;
                        this.blocked = null;
                        this.pendingEncounters = [];
                        return { contactFailure: true, reason };
                    }
                    const first = [...occupants].sort((a, b) => b.leader - a.leader)[0];
                    const def = this.host.data.creatures.templates.get(first.templateId);
                    const name = def?.namePublic || def?.namePrivate || String(first.templateId);
                    this.blocked = {
                        kind: 'combat', creatureId: first.id, templateId: first.templateId,
                        reason: '同格真实生物触发战斗', encounterId: def?.encounterIds[0] ?? 0,
                        encounterIds: [...(def?.encounterIds ?? [])], triggerIds: [], triggerNames: [], name,
                    };
                    this.pendingEncounters = [];
                    if (exclusive && exclusiveIssue == null) {
                        const exEnc = this.host.data.encounters.get(exclusive.encounterId);
                        this.pendingWorldEncounter = {
                            encounterIds: [236, exclusive.encounterId],
                            triggerIds: [], triggerNames: [],
                            name: exEnc?.name ?? '',
                            currentId: exclusive.encounterId,
                        };
                        this.emit(`遭遇 #${exclusive.encounterId}「${exEnc?.name ?? ''}」`, COLORS.important);
                    }
                    this.emit(`遭遇战斗: ${name} (#${first.id})`, COLORS.bad);
                    return { contactFailure: false };
                }
                const c = occupants[0];
                const def = this.host.data.creatures.templates.get(c.templateId);
                const reason = 'Battle 初始化失败：同格地形/角色范围无效';
                this.blocked = {
                    kind: 'combat', creatureId: c.id, templateId: c.templateId,
                    reason, encounterId: def?.encounterIds[0] ?? 0,
                    encounterIds: [...(def?.encounterIds ?? [])], triggerIds: [], triggerNames: [],
                    name: def?.namePublic || def?.namePrivate || String(c.templateId),
                };
                return { contactFailure: true, reason, creatureId: c.id, templateId: c.templateId,
                    encounterId: def?.encounterIds[0] ?? 0 };
            }
            // No battle: a supported AI-exclusive encounter is a non-combat
            // encounter and stays separate from the battle/236 entry path.
            if (exclusive && exclusiveIssue == null) nonCombatExclusive = exclusive;
        }
        // DM.EncounterCheck param2 returns before world trigger evaluation; the
        // DMRUNNING DONE tick calls it with creatures=true (PlayState.as:425).
        if (creatures || options.skipWorldTriggers) {
            if (nonCombatExclusive) {
                const enc = this.host.data.encounters.get(nonCombatExclusive.encounterId);
                this.pendingWorldEncounter = {
                    encounterIds: [nonCombatExclusive.encounterId],
                    triggerIds: [], triggerNames: [],
                    name: enc?.name ?? '', currentId: nonCombatExclusive.encounterId,
                };
                this.emit(`遭遇 #${nonCombatExclusive.encounterId}「${enc?.name ?? ''}」`, COLORS.important);
                return { contactFailure: false };
            }
            this.setSkippedEncounterAudit(creatures ? 'creatures-only' : 'skip-world-triggers');
            return { contactFailure: false };
        }
        const triggersBefore = [...this.remainingTriggers];
        const consumedBefore = new Set(this.host.consumedTriggers);
        const queueBefore = this.encounterQueueSnapshot();
        const date = this.host.date;
        const jsMonth = date.month - 1;
        const dateCheckHour = Math.floor(date.hour);
        const entries: TriggerScreeningEntry[] = [];
        const triggered: number[] = [];
        const nullEncounterTriggerIds: number[] = [];
        const uniqueMatched: TriggerRow[] = [];
        let lastEncounterId = 1;
        for (const trigger of this.remainingTriggers) {
            const checks: TriggerScreeningChecks = {
                hex: null, date: null, location: null, chance: null, preconditions: null,
            };
            const entry: TriggerScreeningEntry = {
                triggerId: trigger.id, name: trigger.name, encounterId: trigger.encounterId, unique: trigger.unique,
                locBased: trigger.locBased, dateBased: trigger.dateBased, hexBased: trigger.hexBased,
                aiPassable: trigger.aiPassable,
                area: { ...trigger.area },
                hexTypes: trigger.hexBased ? [...trigger.hexTypes] : null,
                dateMin: trigger.dateBased ? trigger.dateMin : null,
                dateMax: trigger.dateBased ? trigger.dateMax : null,
                chance: trigger.chance, checks, roll: null,
                triggered: false, queued: false, uniqueConsumed: false, reason: '',
            };
            let hexOk = true;
            let dateOk = true;
            let locOk = true;
            if (trigger.hexBased) {
                hexOk = trigger.hexTypes.includes(hex.code + 1);
                checks.hex = hexOk;
            }
            if (trigger.dateBased) {
                const p = (v: string) => v.split('-').map(Number);
                const [minY, minM, minD, minH] = p(trigger.dateMin);
                const [maxY, maxM, maxD, maxH] = p(trigger.dateMax);
                dateOk =
                    dateCheckHour >= minH && dateCheckHour <= maxH &&
                    date.day >= minD && date.day <= maxD &&
                    jsMonth >= minM && jsMonth <= maxM &&
                    date.year >= minY && date.year <= maxY;
                checks.date = dateOk;
            }
            if (trigger.locBased) {
                locOk = hexDistance({ x: hex.col, y: hex.row }, trigger.area) <= trigger.area.radius;
                checks.location = locOk;
            }
            if (!(hexOk && dateOk && locOk)) {
                entry.reason = !hexOk ? 'hex-mismatch' : !dateOk ? 'date-out-of-range' : 'location-out-of-range';
                entries.push(entry);
                continue;
            }
            const roll = triggerRng();
            entry.roll = roll;
            const chanceOk = roll < trigger.chance;
            checks.chance = chanceOk;
            if (!chanceOk) {
                entry.reason = 'chance-failed';
                entries.push(entry);
                continue;
            }
            const target = this.host.data.encounters.get(trigger.encounterId);
            if (!target) {
                entry.reason = 'encounter-missing';
                entries.push(entry);
                continue;
            }
            const preOk = this.conditionsSatisfied(target);
            checks.preconditions = preOk;
            if (!preOk) {
                entry.reason = 'preconditions-failed';
                entries.push(entry);
                continue;
            }
            entry.triggered = true;
            lastEncounterId = trigger.encounterId;
            if (trigger.encounterId !== 1) triggered.push(trigger.encounterId);
            else nullEncounterTriggerIds.push(trigger.id);
            if (trigger.unique) uniqueMatched.push(trigger);
            entry.reason = trigger.encounterId === 1 ? 'null-encounter' : 'triggered';
            entries.push(entry);
        }
        const screening: TriggerScreeningAudit = {
            hex: { col: hex.col, row: hex.row, code: hex.code, hexTypeId: hex.code + 1, name: hex.type.name },
            date: { year: date.year, month: date.month, day: date.day, hour: date.hour, jsMonth, dateCheckHour },
            remainingTriggerIds: triggersBefore.map((t) => t.id),
            entries,
            triggeredEncounterIds: [...triggered],
            nullEncounterTriggerIds,
            uniqueMatchedTriggerIds: uniqueMatched.map((t) => t.id),
        };
        this.lastTriggerScreening = screening;
        const markConsumed = (ids: number[]) => {
            const set = new Set(ids);
            for (const entry of entries) if (set.has(entry.triggerId)) entry.uniqueConsumed = true;
        };
        const consumeUnique = (): number[] => {
            const ids = uniqueMatched.map((t) => t.id);
            for (const t of uniqueMatched) {
                const idx = this.remainingTriggers.indexOf(t);
                if (idx >= 0) this.remainingTriggers.splice(idx, 1);
                this.ai?.changeTriggerForbidden(t, -1);
                this.host.consumedTriggers.add(t.id);
            }
            markConsumed(ids);
            return ids;
        };
        let outcome: 'queued' | 'blocked' | 'empty' = 'empty';
        let reason: string | null = null;
        let kindAudit: EncounterQueueKindAudit[] = [];
        let consumedIds: number[] = [];
        let rollback: EncounterQueueRollbackAudit | null = null;
        const exclusiveKindAudit = nonCombatExclusive ? this.triggerQueueKinds([nonCombatExclusive.encounterId]) : [];
        if (triggered.length > 0) {
            kindAudit = this.triggerQueueKinds(triggered);
            const issues = kindAudit.filter((entry) => !entry.supported);
            if (issues.length === 0) {
                // Supported story/AI-exclusive encounter(s): queue them for the
                // real encounter panel (DM.NextEncounter pops from the tail),
                // consume unique triggers and keep the batch transactional.
                const currentId = triggered[triggered.length - 1];
                const enc = this.host.data.encounters.get(currentId);
                this.pendingWorldEncounter = {
                    encounterIds: [...(nonCombatExclusive ? [nonCombatExclusive.encounterId] : []), ...triggered],
                    triggerIds: uniqueMatched.map((t) => t.id),
                    triggerNames: uniqueMatched.map((t) => t.name),
                    name: enc?.name ?? '',
                    currentId,
                };
                consumedIds = consumeUnique();
                for (const entry of entries) {
                    if (entry.triggered && entry.encounterId !== 1) entry.queued = true;
                }
                outcome = 'queued';
                this.emit(`遭遇 #${currentId}「${enc?.name ?? ''}」`, COLORS.important);
            } else {
                // Unsupported world encounters: block only the settlement that would
                // have opened them, never fake a result. Do not consume unique triggers
                // or remove their dynamic forbidden rings yet.
                this.remainingTriggers.splice(0, this.remainingTriggers.length, ...triggersBefore);
                for (const id of [...this.host.consumedTriggers]) {
                    if (!consumedBefore.has(id)) this.host.consumedTriggers.delete(id);
                }
                for (const id of consumedBefore) this.host.consumedTriggers.add(id);
                const first = triggered[triggered.length - 1];
                const enc = this.host.data.encounters.get(first);
                const blockedIds = [...(nonCombatExclusive ? [nonCombatExclusive.encounterId] : []), ...triggered];
                this.pendingEncounters = blockedIds;
                this.blocked = {
                    triggerIds: uniqueMatched.map((t) => t.id),
                    encounterIds: blockedIds,
                    encounterId: first,
                    name: enc?.name ?? '',
                    triggerNames: uniqueMatched.map((t) => t.name),
                    reason: issues.map((entry) => `#${entry.encounterId}: ${entry.issue}`).join('; '),
                };
                reason = this.blocked.reason ?? null;
                outcome = 'blocked';
                rollback = {
                    restoredRemainingTriggerIds: this.remainingTriggers.map((t) => t.id),
                    restoredConsumedTriggers: [...this.host.consumedTriggers],
                    uniqueForbiddenRemoved: false,
                    screeningRollsConsumed: entries.filter((entry) => entry.roll != null).length,
                    reason: 'unsupported-encounter-batch',
                };
                const label = `世界遭遇 #${first}「${enc?.name ?? ''}」`;
                this.emit(`未实现: ${label}已触发，世界地图在此停止结算。`, COLORS.bad);
                this.noteOnce(
                    `世界遭遇未实现: ${label} (触发器 #${uniqueMatched.map((t) => t.id).join(', ') || '非unique'}); 已阻止本次结算`,
                );
            }
        } else {
            // Unique triggers whose encounter is already safely ignored (the
            // original encounter id 1 path) may be consumed now. Any trigger
            // that would have opened an unresolved encounter was handled above.
            consumedIds = consumeUnique();
            outcome = 'empty';
            if (nonCombatExclusive) {
                const enc = this.host.data.encounters.get(nonCombatExclusive.encounterId);
                this.pendingWorldEncounter = {
                    encounterIds: [nonCombatExclusive.encounterId],
                    triggerIds: [], triggerNames: [],
                    name: enc?.name ?? '', currentId: nonCombatExclusive.encounterId,
                };
                outcome = 'queued';
                this.emit(`遭遇 #${nonCombatExclusive.encounterId}「${enc?.name ?? ''}」`, COLORS.important);
            }
        }
        const elapsedMs = this.monotonicNow() - this.lastTensionMs;
        const tensionChecked = lastEncounterId === 1 && outcome !== 'blocked';
        let tensionCreated = false;
        if (tensionChecked && elapsedMs > 60_000 && !this.blocked) {
            // DM.EncounterCheck checks real elapsed tension time after the trigger loop.
            this.createTensionNow(triggerRng);
            tensionCreated = true;
        }
        this.lastEncounterQueueAudit = {
            outcome, reason,
            triggerIds: outcome === 'blocked' ? uniqueMatched.map((t) => t.id) : consumedIds,
            encounterIds: [...(nonCombatExclusive ? [nonCombatExclusive.encounterId] : []), ...triggered],
            uniqueMatchedTriggerIds: [...screening.uniqueMatchedTriggerIds],
            uniqueConsumedTriggerIds: consumedIds,
            queueKinds: [...exclusiveKindAudit, ...kindAudit],
            before: queueBefore,
            after: this.encounterQueueSnapshot(),
            rollback,
            tension: { checked: tensionChecked, elapsedMs, created: tensionCreated },
        };
        return { contactFailure: false };
    }

    // DM.NextEncounter pops the queued supported world encounter after the
    // current panel response reaches encounter 1 (null encounter).
    advancePendingWorldEncounter(): { done: boolean; nextId: number | null } {
        const pending = this.pendingWorldEncounter;
        if (!pending) return { done: true, nextId: null };
        const idx = pending.encounterIds.lastIndexOf(pending.currentId);
        if (idx >= 0) pending.encounterIds.splice(idx, 1);
        if (pending.encounterIds.length > 0) {
            const nextId = pending.encounterIds[pending.encounterIds.length - 1];
            pending.currentId = nextId;
            const enc = this.host.data.encounters.get(nextId);
            pending.name = enc?.name ?? pending.name;
            return { done: false, nextId };
        }
        this.pendingWorldEncounter = null;
        return { done: true, nextId: null };
    }

    // DM.NextEncounter for Encounter 236 (combat): remove the queued combat
    // entry once its battle already exists instead of opening a story panel.
    consumePendingCombatEncounter(): { done: boolean; nextId: number | null } {
        const pending = this.pendingWorldEncounter;
        if (!pending || pending.currentId !== 236) return { done: !pending, nextId: pending?.currentId ?? null };
        const idx = pending.encounterIds.lastIndexOf(236);
        if (idx >= 0) pending.encounterIds.splice(idx, 1);
        if (pending.encounterIds.length > 0) {
            const nextId = pending.encounterIds[pending.encounterIds.length - 1];
            pending.currentId = nextId;
            const enc = this.host.data.encounters.get(nextId);
            pending.name = enc?.name ?? pending.name;
            return { done: false, nextId };
        }
        this.pendingWorldEncounter = null;
        return { done: true, nextId: null };
    }

    // A supported response target that is another supported story encounter.
    // ConfirmResponse appends the response target to the DM event queue; in the
    // pending list model this replaces the current top entry so a chained
    // response (e.g. 70 -> 2250 -> null) pops 2250, not 70 again.
    setPendingWorldEncounterCurrent(id: number): void {
        if (!this.pendingWorldEncounter) return;
        const pending = this.pendingWorldEncounter;
        const idx = pending.encounterIds.lastIndexOf(pending.currentId);
        if (idx >= 0) pending.encounterIds[idx] = id;
        else pending.encounterIds.push(id);
        pending.currentId = id;
        const enc = this.host.data.encounters.get(id);
        pending.name = enc?.name ?? pending.name;
    }

    // Opening a supported encounter failed: keep the world safely blocked with
    // the original blocked record instead of faking a settlement.
    failPendingWorldEncounter(reason: string): void {
        const pending = this.pendingWorldEncounter;
        if (!pending) return;
        this.pendingWorldEncounter = null;
        this.pendingEncounters = [...pending.encounterIds];
        this.blocked = {
            triggerIds: [...pending.triggerIds],
            encounterIds: [...pending.encounterIds],
            encounterId: pending.currentId,
            name: pending.name,
            triggerNames: [...pending.triggerNames],
            kind: 'encounter',
            reason,
        };
        this.emit(`未实现: 世界遭遇 #${pending.currentId}「${pending.name}」无法打开: ${reason}`, COLORS.bad);
        this.noteOnce(`世界遭遇 #${pending.currentId} 无法打开: ${reason}`);
    }

    // PlayState.UpdateVisibility
    updateVisibility(hex: HexTile | null, roll: () => number = Math.random): void {
        if (!hex || this.inVisibility) return;
        this.inVisibility = true;
        try {
            for (const tile of this.visibleTiles) tile.exploredState = 1;
            this.visibleTiles = [];
            const light = hex.type.lightLevels[this.timeOfDay] ?? 0;
            let radius = Math.max(light * this.stats.stats.nVisionRange, 0);
            radius += hex.type.vizIncrease;
            const visible = getVisibleHexes(
                this.grid,
                { x: hex.col, y: hex.row },
                radius,
                this.stats.stats.fMinLightLevel,
                this.timeOfDay,
            );
            const hadBlur = this.hasCondition(COND_BLUR);
            if (light + this.stats.stats.m_fLightLevel < this.stats.stats.fMinLightLevel) {
                if (!hadBlur) {
                    this.rawAdd(COND_BLUR);
                    this.recomputeStats();
                    const desc = this.host.data.conditions.get(COND_BLUR)?.desc ?? '';
                    if (desc) this.emit(desc.replace(/<us>/gi, this.playerName));
                }
                if (this.movesLeft - hex.type.terrainCost > 1) {
                    this.movesLeft = 1 + hex.type.terrainCost;
                }
            } else if (hadBlur) {
                this.rawRemove(COND_BLUR);
                this.recomputeStats();
                this.emit(this.playerName + ' 你又能看到了.', COLORS.good);
            }
            for (const tile of visible) {
                if (tile) this.updateScavengeTile(tile, true, roll);
            }
            const seen = new Set<HexTile>();
            for (const tile of visible) {
                if (seen.has(tile)) continue;
                seen.add(tile);
                tile.exploredState = 0;
                this.visibleTiles.push(tile);
            }
            this.mapVersion += 1;
        } finally {
            this.inVisibility = false;
        }
    }

    // PlayState.AlignPlayerToHex (AlignCreatureToHex + UpdateCampItems + visibility/degrade)
    private alignPlayerToHex(target: HexTile, roll: () => number = Math.random): void {
        const oldTile = this.currentHex;
        for (const id of oldTile?.type.condIds ?? []) {
            if (id <= 0 || !this.hasCondition(id)) continue;
            if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(id, roll);
            else this.rawRemove(id);
        }
        for (const id of target.type.condIds) {
            if (id <= 0) continue;
            if (this.host.worldAddCondition) this.host.worldAddCondition(id, roll);
            else this.rawAdd(id);
        }
        if (!this.hasCondition(120) && !this.hasCondition(121)) {
            if (this.host.worldAddCondition) this.host.worldAddCondition(98, roll);
            else this.rawAdd(98);
        }
        this.recomputeStats();
        target.visited = true;
        this.currentHex = target;
        this.host.hex = { x: target.col, y: target.row };
        // AS3 AlignPlayerToHex line 2138: UpdateCampItems before UpdateVisibility (line 2146).
        this.host.updateCampItems?.(roll);
        this.updateVisibility(target, roll);
        this.host.onMoveTimeDegrade?.(roll);
        this.host.onHexMovedCraftClear?.();
        // AlignPlayerToHex -> UpdateVisibility already updates scavenge/ground loot above.
        if (target.code === 20 && !this.hasCondition(366)) {
            this.rawAdd(366);
            this.recomputeStats();
            const desc = this.host.data.conditions.get(366)?.desc ?? '';
            if (desc) this.emit(desc.replace(/<us>/gi, this.playerName));
        }
    }

    // PlayState.MovePlayer
    movePlayer(target: HexTile | null, rng: () => number = Math.random): MoveResult {
        const from = this.currentHex;
        const to = target ?? from;
        const base: MoveResult = { result: 'ignored', from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
        if (this.blocked || this.pendingWorldEncounter) {
            if (this.host.alive === false) {
                this.emit('角色已死亡，无法移动。', COLORS.bad);
                this.lastMove = { ...base, result: 'rejected', reason: 'dead', message: '角色已死亡，无法移动。' };
                return this.lastMove;
            }
            this.lastMove = { ...base, result: 'blocked' };
            return this.lastMove;
        }
        if (!target) {
            this.lastMove = base;
            return this.lastMove;
        }
        if (target === this.currentHex) {
            // PlayState.MovePlayer same hex -> ShowItems(): world screen opens
            // GUIInventory PANEL_ITEMS.
            this.lastMove = { ...base, result: 'show-items' };
            return this.lastMove;
        }
        if (this.asleep) {
            this.emit('正在睡眠中，无法移动。');
            this.lastMove = { ...base, result: 'rejected', reason: 'asleep', message: '正在睡眠中，无法移动。' };
            return this.lastMove;
        }
        const dist = hexDistance({ x: from.col, y: from.row }, { x: target.col, y: target.row });
        if (dist !== 1) {
            this.lastMove = { ...base, result: 'ignored', reason: 'not-adjacent', distance: dist };
            return this.lastMove;
        }
        if (!target.type.passable) {
            this.emit('这块区域不能通行.');
            this.lastMove = { ...base, result: 'rejected', reason: 'impassable', message: '这块区域不能通行.' };
            return this.lastMove;
        }
        if (this.hasCondition(COND_OVERWEIGHT)) {
            this.emit('负重过高不能移动.');
            this.lastMove = { ...base, result: 'rejected', reason: 'overweight', message: '负重过高不能移动.' };
            return this.lastMove;
        }
        if (this.movesLeft <= 0) {
            this.emit('本回合没有行动点数了.');
            this.lastMove = { ...base, result: 'rejected', reason: 'no-ap', message: '本回合没有行动点数了.' };
            return this.lastMove;
        }
        const cost = target.type.terrainCost;
        const ownsProduction = rng === Math.random;
        const moveRng = this.turnRng(rng);
        const rngSnap = moveRng.snapshot();
        const worldBefore = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        // AlignCreatureToHex deposits scent before MovePlayer subtracts terrain cost.
        const scentBeforeMove = this.movesLeft;
        this.alignPlayerToHex(target, moveRng);
        this.movesLeft -= cost * this.stats.stats.m_fMoveCost;
        this.sleepDebt += cost * this.stats.stats.m_fFatigueModifier;
        this.ai.leaveScent(target, 'player', this.stats.stats.m_fScent, scentBeforeMove, this.totalMovesPerTurn);
        if (this.movesLeft < 0) this.movesLeft = 0;
        if (this.hasCondition(COND_RUN)) {
            this.reserveRemaining -= 1;
            if (this.reserveRemaining <= 0) {
                this.reserveRemaining = 0;
                this.rawRemove(COND_RUN);
                this.recomputeStats();
            }
        }
        this.updateStatus();
        const contact = this.encounterCheck(target, false, true, moveRng);
        if (contact.contactFailure) {
            this.restoreCombatWorldSnapshot(worldBefore);
            this.restoreSaveRawForRollback(saveRawBefore);
            moveRng.restore(rngSnap);
            if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
            if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            const reason = contact.reason ?? '不支持的接触';
            const message = `未实现: ${reason}，本次移动已完整回滚。`;
            this.emit(message, COLORS.bad);
            this.lastMove = { ...base, result: 'rejected', reason: 'unsupported-contact', message };
            return this.lastMove;
        }
        if (ownsProduction) this.commitProductionRng();
        this.lastMove = { ...base, result: 'moved', to: { x: target.col, y: target.row }, cost };
        return this.lastMove;
    }

    planPlayerRoute(target: HexTile | null): { ok: boolean; reason?: string; steps: MoveRouteStep[]; totalCost: number } {
        const from = this.currentHex;
        if (!target) return { ok: false, reason: 'no-target', steps: [], totalCost: 0 };
        if (target === from) return { ok: true, steps: [], totalCost: 0 };
        if (!target.type.passable) return { ok: false, reason: 'impassable', steps: [], totalCost: 0 };
        const steps = findHexRoute(this.grid, { x: from.col, y: from.row }, { x: target.col, y: target.row });
        if (!steps) return { ok: false, reason: 'no-route', steps: [], totalCost: 0 };
        return { ok: true, steps, totalCost: steps.reduce((sum, step) => sum + step.cost, 0) };
    }

    // Port route helper: Shift+click executes the same per-step PlayState.MovePlayer
    // transaction repeatedly until the target is reached or an interaction stops it.
    autoWalkPlayer(target: HexTile | null, rng: () => number = Math.random): AutoWalkResult {
        const from = this.currentHex;
        const to = target ?? from;
        const make = (result: AutoWalkResult['result'], planned: MoveRouteStep[],
            completed: MoveRouteStep[], reason?: string, message?: string): AutoWalkResult => {
            const route: AutoWalkResult = {
                result, reason, message,
                from: { x: from.col, y: from.row },
                target: { x: to.col, y: to.row },
                final: { x: this.currentHex.col, y: this.currentHex.row },
                planned: planned.map((step) => ({ ...step })),
                completed: completed.map((step) => ({ ...step })),
                plannedCost: planned.reduce((sum, step) => sum + step.cost, 0),
                totalCost: completed.reduce((sum, step) => sum + step.cost, 0),
                steps: completed.length,
            };
            this.lastRoute = route;
            return route;
        };
        if (this.blocked || this.pendingWorldEncounter) {
            const message = this.host.alive === false ? '角色已死亡，无法移动。' : undefined;
            if (message) this.emit(message, COLORS.bad);
            this.lastMove = { result: this.host.alive === false ? 'rejected' : 'blocked',
                reason: this.host.alive === false ? 'dead' : undefined, message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make(this.lastMove.result === 'blocked' ? 'blocked' : 'rejected', [], [],
                this.lastMove.reason, message);
        }
        if (!target) {
            this.lastMove = { result: 'ignored', from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('ignored', [], []);
        }
        if (target === this.currentHex) {
            this.lastMove = { result: 'show-items', from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('show-items', [], []);
        }
        if (this.asleep) {
            const message = '正在睡眠中，无法移动。';
            this.emit(message);
            this.lastMove = { result: 'rejected', reason: 'asleep', message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('rejected', [], [], 'asleep', message);
        }
        if (!target.type.passable) {
            const message = '这块区域不能通行.';
            this.emit(message);
            this.lastMove = { result: 'rejected', reason: 'impassable', message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('rejected', [], [], 'impassable', message);
        }
        if (this.hasCondition(COND_OVERWEIGHT)) {
            const message = '负重过高不能移动.';
            this.emit(message);
            this.lastMove = { result: 'rejected', reason: 'overweight', message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('rejected', [], [], 'overweight', message);
        }
        if (this.movesLeft <= 0) {
            const message = '本回合没有行动点数了.';
            this.emit(message);
            this.lastMove = { result: 'rejected', reason: 'no-ap', message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('rejected', [], [], 'no-ap', message);
        }
        const plan = this.planPlayerRoute(target);
        if (!plan.ok) {
            const message = plan.reason === 'no-route' ? '找不到可行走路线.' : '这块区域不能通行.';
            this.emit(message);
            this.lastMove = { result: 'rejected', reason: plan.reason, message,
                from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('rejected', [], [], plan.reason, message);
        }
        if (plan.steps.length === 0) {
            this.lastMove = { result: 'show-items', from: { x: from.col, y: from.row }, to: { x: to.col, y: to.row } };
            return make('show-items', [], []);
        }
        const planned = plan.steps;
        const completed: MoveRouteStep[] = [];
        let stopReason: string | undefined;
        let stopMessage: string | undefined;
        let stoppedBeforeStep = false;
        for (const step of planned) {
            if (this.blocked || this.pendingWorldEncounter) {
                stopReason = this.pendingWorldEncounter ? 'encounter' : 'blocked';
                break;
            }
            if (this.movesLeft <= 0) {
                const message = '本回合没有行动点数了.';
                this.emit(message);
                this.lastMove = { result: 'rejected', reason: 'no-ap', message,
                    from: { x: this.currentHex.col, y: this.currentHex.row }, to: { x: step.x, y: step.y } };
                stopReason = 'no-ap';
                stopMessage = message;
                stoppedBeforeStep = true;
                break;
            }
            const tile = this.grid.getTile(step.x, step.y);
            if (!tile) {
                stopReason = 'no-route';
                break;
            }
            const res = this.movePlayer(tile, rng);
            if (res.result !== 'moved') {
                stopReason = res.reason ?? res.result;
                stopMessage = res.message;
                stoppedBeforeStep = true;
                break;
            }
            completed.push({ ...step });
            if (this.pendingWorldEncounter) { stopReason = 'encounter'; break; }
            if (this.battle) { stopReason = 'combat'; break; }
            if (this.blocked) { stopReason = 'blocked'; break; }
        }
        if (stopReason) {
            if (completed.length === 0) {
                const result = this.lastMove?.result === 'blocked' ? 'blocked'
                    : this.lastMove?.result === 'ignored' ? 'ignored'
                    : this.lastMove?.result === 'rejected' || stoppedBeforeStep ? 'rejected' : 'interrupted';
                return make(result, planned, completed, stopReason, stopMessage ?? this.lastMove?.message);
            }
            return make('interrupted', planned, completed, stopReason, stopMessage ?? this.lastMove?.message);
        }
        return make('moved', planned, completed);
    }

    debugTeleportPlayerForTest(x: number, y: number, opts: { updateVisibility?: boolean } = {}): boolean {
        const tile = this.grid.getTile(x, y);
        if (!tile) return false;
        tile.visited = true;
        this.currentHex = tile;
        this.host.hex = { x: tile.col, y: tile.row };
        this.centerCameraOnHex(tile);
        if (opts.updateVisibility) this.updateVisibility(tile, () => 0.5);
        return true;
    }

    // Creature.EndTurn + GUIInventoryWound.EndTurn + blood/immune restore.
    // GUIInventory.ConfirmResponse -> PlayState.EndPlayerTurn(0, false) -> UpdatePlayer.
    endPlayerTurnZeroForEncounter(): void {
        this.playerEndTurn(0, this.weather);
    }

    // DMC coefficient m_fDMCCoeff (DM.m_ptDMC = (57,192), radius 20, DMCHexes = [13]).
    dmcCoefficient(tile: HexTile = this.currentHex): number {
        return hexDmcCoefficient(tile);
    }

    currentGameHour(): number {
        const d = this.host.date;
        return (Date.UTC(d.year, d.month - 1, d.day) + d.hour * 3600000) / 3600000;
    }

    // FlxHexTile.UpdateScavengeItems(date, param2): initial terrain ground loot once
    // (bScavenged), then refreshable m_vScavengeItems site tokens (max 5).
    updateScavengeTile(tile: HexTile, param2: boolean, roll: () => number = Math.random): void {
        const key = tile.col + ',' + tile.row;
        let st = this.tileScavenge.get(key);
        if (!st) {
            st = { bScavenged: false, lastUpdateHour: null, siteUids: [] };
            this.tileScavenge.set(key, st);
        }
        const inv = this.host.inv;
        const data = this.host.data;
        const onUnsupported = (m: string) => this.noteOnce(m);

        if (!st.bScavenged) {
            const loot = generateTreasureLoot(data, inv, tile.type.treasureId, {
                param1: true,
                roll,
                onUnsupported,
            });
            const ground = inv.groundContainer(key, true);
            if (ground) {
                const placedRes = inv.placeManyAuto(ground.uid, loot.allTopUids, { allowSub: true });
                for (const uid of placedRes.unplaced) {
                    inv.markUnplaced(uid);
                    const name = inv.items.get(uid)?.def.name ?? '';
                    this.emit('地面没有足够空间放置 ' + name + '。', COLORS.important);
                    onUnsupported('初始地面宝物超出地面容量，物品已保留在未放置列表');
                }
            }
            st.bScavenged = true;
        }

        // refreshScavengePool pure logic mirrored with instance-backed site pools.
        const coeff = this.dmcCoefficient(tile);
        const gate = roll();
        if (param2 === false || !tile.type.passable || st.siteUids.length >= 5 || gate > coeff) return;

        const attachBatch = (allUnitUids: number[], roots: number[]) => {
            st.siteUids.push(...roots);
            const container = inv.siteContainer(key);
            if (!container) return;
            const res = inv.placeManyAuto(container.uid, allUnitUids, { allowSub: false });
            for (const u of res.unplaced) {
                // Site tokens belong in site container; if capacity ever overflows, keep unplaced + note.
                inv.markUnplaced(u);
                onUnsupported('搜寻点列表物品放入地块临时容器失败，已标记未放置');
            }
        };

        const nowHour = this.currentGameHour();
        if (st.lastUpdateHour == null) {
            st.lastUpdateHour = nowHour;
            const initial = generateTreasureLoot(data, inv, tile.type.scavengeInitialId, {
                param1: false,
                roll,
                onUnsupported,
            });
            if (st.siteUids.length < 5) attachBatch(initial.allTopUids, initial.roots);
            else inv.discardGenerated(initial.allTopUids);
            // In AS3 _loc6_ stays NaN in this branch, so the hourly block does not run.
            return;
        }

        const elapsed = nowHour - st.lastUpdateHour;
        if (elapsed >= 1) {
            const capped = elapsed > 300 ? 300 : elapsed;
            const perHourTable = Math.trunc(tile.type.scavengeItemsIdPerHour);
            let remaining = capped;
            while (remaining > 0) {
                if (roll() <= coeff) {
                    const hourly = generateTreasureLoot(data, inv, perHourTable, {
                        param1: false,
                        roll,
                        onUnsupported,
                    });
                    if (st.siteUids.length < 5) attachBatch(hourly.allTopUids, hourly.roots);
                    else inv.discardGenerated(hourly.allTopUids);
                }
                remaining--;
            }
            st.lastUpdateHour = nowHour;
        }
    }

    // Pure pool refresh helper exposed for sample parity checks.
    static refreshPoolSample(pool: RefreshPoolState<string>, hour: number, visible: boolean, passable: boolean, coeff: number, gen: (initial: boolean) => string[], roll: () => number): RefreshPoolState<string> {
        return refreshScavengePool(pool, hour, visible, passable, coeff, gen, roll);
    }

    // DM.RestockShops: clear every barter hex ground object, generate its
    // nRestockTreasureID treasure and place it back, then set the tile's
    // barter mode (BARTER_SELL=2, or BARTER_BUYSELL=1 when bBuys=1).
    restockShops(rng: () => number = Math.random,
        options: { fault?: 'apply-throw' | 'validate-fail' | 'capacity-fail' } = {}): RestockShopsResult {
        const inv = this.host.inv;
        const data = this.host.data;
        const invBefore = inv.captureState();
        const tilesBefore = data.barterHexes.map((def) => {
            const tile = this.grid.getTile(def.x, def.y);
            return { tile, barterTile: tile?.barterTile ?? 0 };
        });
        const result: RestockShopsResult = { ok: true, rolledBack: false, shops: [], unsupported: [] };
        const rollback = (reason: string): RestockShopsResult => {
            inv.restoreState(invBefore);
            for (const prev of tilesBefore) {
                if (prev.tile) prev.tile.barterTile = prev.barterTile;
            }
            result.ok = false;
            result.rolledBack = true;
            result.reason = reason;
            return result;
        };
        const destroyTree = (uid: number): number => {
            const item = inv.items.get(uid);
            if (!item) return 0;
            let count = 0;
            for (const child of [...item.contents]) count += destroyTree(child);
            for (const comp of [...item.components]) {
                if (comp !== uid) count += destroyTree(comp);
            }
            if (inv.destroyConsumedTree(uid)) count += 1;
            return count;
        };
        try {
            for (const def of data.barterHexes) {
                const tile = this.grid.getTile(def.x, def.y);
                if (!tile) throw Error(`商店格坐标无效: ${def.x},${def.y}`);
                const key = `${tile.col},${tile.row}`;
                tile.barterTile = 0;
                let cleared = 0;
                const existing = inv.groundContainer(key, false);
                if (existing) {
                    for (const uid of [...existing.contents]) cleared += destroyTree(uid);
                }
                const unsupported: string[] = [];
                const loot = generateTreasureLoot(data, inv, def.treasureId, {
                    roll: rng,
                    onUnsupported: (message) => unsupported.push(message),
                });
                for (const message of unsupported) {
                    if (!result.unsupported.includes(message)) result.unsupported.push(message);
                }
                const ground = inv.groundContainer(key, true);
                if (!ground) throw Error(`无法创建商店地面容器: ${key}`);
                const placed = inv.placeManyAuto(ground.uid, loot.allTopUids, { allowSub: true });
                const entry = {
                    id: def.id, x: def.x, y: def.y, buys: def.buys, treasureId: def.treasureId,
                    barterTile: 0, cleared, spawned: loot.allTopUids.length,
                    placed: placed.placed.length, unplaced: placed.unplaced.length,
                };
                result.shops.push(entry);
                if (placed.unplaced.length > 0) {
                    throw Error(`商店 ${def.id} 地面容量不足，${placed.unplaced.length} 件商品无法放置`);
                }
                tile.barterTile = def.buys ? 1 : 2;
                entry.barterTile = tile.barterTile;
            }
            if (options.fault === 'capacity-fail') throw Error('商店补货容量失败（故障注入）');
            if (options.fault === 'validate-fail') throw Error('商店补货校验失败（故障注入）');
            if (options.fault === 'apply-throw') throw Error('商店补货 apply 异常');
        } catch (error) {
            return rollback(error instanceof Error ? error.message : String(error));
        }
        return result;
    }

    siteItemUids(hexKey?: string): number[] {
        const key = hexKey ?? this.currentHex.col + ',' + this.currentHex.row;
        const st = this.tileScavenge.get(key);
        if (!st) return [];
        return st.siteUids.filter((uid) => this.host.inv.items.has(uid));
    }

    removeSiteItemByUid(uid: number, hexKey?: string): boolean {
        const key = hexKey ?? this.currentHex.col + ',' + this.currentHex.row;
        const st = this.tileScavenge.get(key);
        if (!st) return false;
        const idx = st.siteUids.indexOf(uid);
        if (idx < 0) return false;
        if (!this.host.inv.consumeInstance(uid)) {
            this.noteOnce('搜寻点移除失败：物品含内容物或不存在，已保留该搜寻点');
            return false;
        }
        st.siteUids.splice(idx, 1);
        return true;
    }

    siteItems(hexKey?: string): ItemInstance[] {
        return this.siteItemUids(hexKey)
            .map((uid) => this.host.inv.items.get(uid))
            .filter((i): i is ItemInstance => !!i);
    }

    private isCrippled(which: 1 | 2 | 3 | 4): boolean {
        if (this.host.crippled?.has(which)) return true;
        for (const [id, count] of this.host.conditions) {
            if (count <= 0) continue;
            const def = this.host.data.conditions.get(id);
            if (!def) continue;
            const idx = def.fieldNames.indexOf('Crippled');
            if (idx >= 0 && Number(def.modifiers[idx]) === which) return true;
        }
        return false;
    }

    private armCrippled(which: 1 | 2): boolean {
        return this.isCrippled(which);
    }

    // PlayState.UpdatePlayerUI: btnHideTracks killed when both arms are crippled (line 1624).
    get bothArmsCrippled(): boolean {
        return this.isCrippled(1) && this.isCrippled(2);
    }

    // PlayState.UpdateStatus bScavenge (lines 1738-1746) + !blocked.
    get canScavenge(): boolean {
        if (this.blocked || this.pendingWorldEncounter || this.host.alive === false) return false;
        return (
            this.movesLeft > 0 &&
            this.siteItemUids().length > 0 &&
            !this.armCrippled(1) &&
            !this.armCrippled(2)
        );
    }

    private playerEndTurn(hours: number, weather: WeatherState | null, rng: () => number = Math.random,
        opts: { inBattle?: boolean } = {}): void {
        if (hours > 0) {
            // Creature.EndTurn: condition.Update loop runs BEFORE RemoveCondition(106) and wound EndTurn.
            this.host.onCreatureEndTurnConditions?.(hours, rng);
            // Creature.EndTurn: RemoveCondition(106) before wounds update; each
            // bleeding wound re-adds it through its own EndTurn.
            if (this.hasCondition(106)) {
                this.rawRemove(106);
                this.recomputeStats();
            }
            this.host.wounds.endTurnAll(hours, rng, this.host.gameNowMs?.());
            // Creature.EndTurn lines 1028-1046: GetItems(true,true,false,true) EquipDegrade + TimeDegrade.
            if (this.host.onCreatureEquipAndTimeDegrade) this.host.onCreatureEquipAndTimeDegrade(hours, this.host.gameNowMs?.() ?? 0, rng);
            else this.host.degradeWoundEquipmentForTurn?.(hours, rng);
            this.recomputeStats();
            const s = this.stats.stats;
            // Wound EndTurn adds condition 106 before debts accrue, so bleeding
            // raises fWaterConsumptionRate for this hour.
            if (s.fFoodConsumptionRate > 0) this.foodDebt += hours * s.fFoodConsumptionRate;
            if (s.fWaterConsumptionRate > 0) this.waterDebt += hours * s.fWaterConsumptionRate;
            // Creature.EndTurn lines 1055-1077: sleep vs awake fatigue branch.
            const fullyRested = 7; // Creature.Initialize fFullyRested = 7 (not modified by conditions).
            if (this.asleep) {
                this.hoursSlept += hours;
                this.lastSleepQualityUsed = s.fSleepQuality;
                this.sleepDebt = (this.sleepDebt * (fullyRested - this.hoursSlept * s.fSleepQuality)) / fullyRested;
                if (this.sleepDebt <= 0) {
                    this.sleepDebt = 0;
                    this.setAsleep(false, rng);
                } else if (opts.inBattle) {
                    this.rawAdd(147);
                    this.recomputeStats();
                }
            } else {
                if (this.sleepDebt <= 0) this.sleepDebt = 0;
                this.sleepDebt += hours;
                this.hoursSlept = 0;
            }
            if (weather) this.exposure(hours, weather);
            if (this.resting) this.floatyText = '恢复中...';
            if (this.movesLeft < 0) this.movesLeft = 0;
            const baseBlood = this.host.vitalsBase?.blood ?? 1;
            if (this.blood < baseBlood) {
                let factor = 10 - 10 * (1 - (baseBlood - this.blood) / baseBlood);
                if (factor < 1) factor = 1;
                this.blood += hours * this.stats.stats.m_fBloodRestoreRate * factor;
            }
            const baseImmune = this.host.vitalsBase?.immune ?? 1;
            if (this.immune < baseImmune) {
                this.immune += hours * this.stats.stats.m_fImmuneRestoreRate;
            }
            if (this.blood > baseBlood) this.blood = baseBlood;
            if (!opts.inBattle && !this.hasCondition(376)) {
                this.reserveRemaining += this.movesLeft;
                this.reserveRemaining = Math.min(this.stats.stats.m_fMoveReserve, this.reserveRemaining);
                this.movesLeft += ((this.movesPerTurn + this.stats.stats.fMovesPerTurnModifier) * hours) / HOURS_PER_TURN;
                if (this.movesLeft > this.movesPerTurn + this.stats.stats.fMovesPerTurnModifier) {
                    this.movesLeft = this.movesPerTurn + this.stats.stats.fMovesPerTurnModifier;
                }
                if (this.movesLeft < -50) this.movesLeft = 0;
                else if (this.movesLeft < 1) this.movesLeft = 1;
                if (this.reserveRemaining < 0) this.reserveRemaining = 0;
            }
        }
        // Creature.EndTurn lines 1130-1143 run even when hours === 0.
        this.updateStatus();
        this.detectionLevel = 0.25;
        if (this.foodDebt < 0) this.foodDebt = 0;
        if (this.waterDebt < 0) this.waterDebt = 0;
        if (this.battle === null && this.hasCondition(143) && !this.asleep &&
            !this.isCrippled(3) && !this.isCrippled(4)) {
            if (this.conditionQueueActive) {
                this.queueConditionChange(143, -1);
            } else if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(143, rng);
            else {
                this.rawRemove(143);
                this.host.applyPointerConditionFields?.(143, -1);
            }
            this.recomputeStats();
        }
    }

    // Creature.Restart/set Resting (lines 1668-1685).
    get resting(): boolean {
        return this.m_bResting;
    }

    setResting(value: boolean): void {
        this.m_bResting = value;
        if (this.settingResting) return;
        this.settingResting = true;
        try {
            if (value) {
                this.queueConditionAdd(185);
                if (!this.conditionQueueActive) this.recomputeStats();
            } else {
                this.queueConditionRemove(185);
                if (!this.conditionQueueActive) this.recomputeStats();
            }
        } finally {
            this.settingResting = false;
        }
    }

    get restButtonHint(): boolean {
        const b = this.host.vitalsBase;
        return this.blood + this.pain + this.immune < (b?.blood ?? 1) + (b?.pain ?? 1) + (b?.immune ?? 1);
    }

    get sleepButtonHint(): boolean {
        return this.sleepDebt > 16;
    }

    // Creature.set Asleep (lines 1567-1610). Returns current asleep state.
    setAsleep(value: boolean, rng: () => number = Math.random): boolean {
        this.recomputeStats();
        if (!value) {
            const sq = this.stats.stats.fSleepQuality;
            const chance = 1 - sq + Math.max(0, (7 + 8 - this.sleepDebt) / 7);
            const roll = rng();
            if (roll < chance) {
                this.asleep = false;
                if (this.hasCondition(18)) {
                    if (this.host.worldRemoveCondition) this.host.worldRemoveCondition(18, rng);
                    else { this.rawRemove(18); this.recomputeStats(); }
                    this.recomputeStats();
                    this.movesLeft = this.movesPerTurn + this.stats.stats.fMovesPerTurnModifier;
                    if (this.hoursSlept <= 1 && roll <= 1 - sq) this.emit(this.playerName + ' 难以入睡.');
                    else this.emit(this.playerName + ' 醒来.');
                }
            } else if (this.host.alive !== false) {
                this.emit(this.playerName + ': ...zzz...');
            }
        } else if (!this.asleep) {
            this.asleep = true;
            this.hoursSlept = 0;
            if (this.host.worldAddCondition) this.host.worldAddCondition(18, rng);
            // KnockDown = 1 adds conditions 143 and 147 (Creature.as:1662-1666).
            this.host.worldAddCondition?.(143, rng);
            this.host.worldAddCondition?.(147, rng);
            this.recomputeStats();
            this.updateStatus();
        }
        return this.asleep;
    }

    // Creature.ForceAwake (lines 1524-1530).
    forceAwake(rng: () => number = Math.random): void {
        const saved = this.sleepDebt;
        this.sleepDebt = 0;
        this.setAsleep(false, rng);
        this.sleepDebt = saved;
    }

    private aiPlayerInfo(): { morale: number; modeMorale: number; detection: number } {
        return { morale: this.host.morale ?? 0, modeMorale: this.currentAttackMode?.morale ?? 0,
            detection: this.detectionLevel };
    }

    // Single tick of PlayState GAMESTATE_DMRUNNING loop (lines 405-431),
    // preflighting AI before a sleeping/resting player's time advances.
    stepAutoTurnOnce(rng: () => number = Math.random, prepared?: ReturnType<CreatureWorld['planTurn']>): { advanced: boolean; stillActive: boolean; reason?: string } {
        if (this.blocked || this.pendingWorldEncounter) return { advanced: false, stillActive: false, reason: 'blocked' };
        const ownsProduction = rng === Math.random;
        const turnRng = this.turnRng(rng);
        const snap = turnRng.snapshot();
        const plan = prepared ?? this.ai.planTurn(this.currentHex, this.host.conditions, this.timeOfDay, this.asleep,
            turnRng, (tile) => this.host.groundFor(tile.col, tile.row).length > 0, this.host.date.hour, this.playerName, this.aiPlayerInfo(),
                (tile) => this.host.groundTotalValue?.(tile.col, tile.row) ?? 0);
        if (plan.block) {
            turnRng.restore(snap);
            const multi = this.multiAIContactIssue(plan.block) != null;
            this.blockCreature(plan.block);
            return { advanced: false, stillActive: false, reason: multi ? 'unsupported-contact' : 'blocked' };
        }
        // AlignCreatureToHex stops Resting when a creature enters a currently
        // visible tile (exploredState 0) that the player can see.
        if (this.resting && !this.asleep) {
            const conditions = new Map(this.ai.creatures.map((c) => [c.id, [...c.conditions]]));
            for (const s of plan.steps) {
                const conds = conditions.get(s.id);
                if (!conds) continue;
                if (s.blur === 'add' && !conds.includes(109)) conds.push(109);
                else if (s.blur === 'remove') {
                    const idx = conds.indexOf(109);
                    if (idx >= 0) conds.splice(idx, 1);
                }
                const tile = this.grid.getTile(s.to.col, s.to.row);
                if (tile && tile.exploredState === 0 && this.playerCanSeeCreatureAt(conds, tile)) {
                    const restWorldBefore = this.captureCombatWorldSnapshot();
                    const restSaveRawBefore = this.captureSaveRawForRollback();
                    const restMessagesBefore = this.messages.length;
                    const restUnsupportedBefore = this.unsupported.length;
                    const restAiNow = this.host.gameNowMs?.() ?? 0;
                    this.ai.applyPlan(plan, restAiNow);
                    if (plan.steps.length) this.mapVersion++;
                    const restAiEncounters = this.processAIEncounterQueues(turnRng, restAiNow);
                    if (!restAiEncounters.ok) {
                        this.restoreCombatWorldSnapshot(restWorldBefore);
                        this.restoreSaveRawForRollback(restSaveRawBefore);
                        turnRng.restore(snap);
                        if (this.messages.length > restMessagesBefore) this.messages.splice(restMessagesBefore);
                        if (this.unsupported.length > restUnsupportedBefore) this.unsupported.splice(restUnsupportedBefore);
                        this.emit(`未实现: ${restAiEncounters.reason ?? '不支持的 AI 遭遇'}，本次回合已完整回滚。`, COLORS.bad);
                        return { advanced: false, stillActive: false, reason: 'unsupported-contact' };
                    }
                    this.setResting(false);
                    this.floatyText = '停止休息: 附近有生物.';
                    if (ownsProduction) this.commitProductionRng();
                    return { advanced: false, stillActive: false, reason: 'rest-stopped' };
                }
            }
        }
        const wakeStep = this.asleep ? plan.steps.find((s) => s.wakesSleepingPlayer) : null;
        const worldBefore = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        const rollbackContact = (contact: EncounterCheckOutcome): { advanced: boolean; stillActive: boolean; reason?: string } => {
            this.restoreCombatWorldSnapshot(worldBefore);
            this.restoreSaveRawForRollback(saveRawBefore);
            turnRng.restore(snap);
            if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
            if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            const message = `未实现: ${contact.reason ?? '不支持的接触'}，本次回合已完整回滚。`;
            this.emit(message, COLORS.bad);
            return { advanced: false, stillActive: false, reason: 'unsupported-contact' };
        };
        const aiNow = this.host.gameNowMs?.() ?? 0;
        this.ai.applyPlan(plan, aiNow);
        if (plan.steps.length) this.mapVersion++;
        const aiEncounters = this.processAIEncounterQueues(turnRng, aiNow);
        if (!aiEncounters.ok) return rollbackContact({ contactFailure: true, reason: aiEncounters.reason });
        if (wakeStep) {
            // PlayState GAMESTATE_DMRUNNING DONE branch: Asleep=false setter attempt after
            // MoveCreatures; a successful wake ends auto-sleep without advancing the hour.
            this.setAsleep(false, turnRng);
            if (!this.asleep) {
                this.floatyText = '附近有生物，你惊醒了。';
                this.emit('附近有生物，你惊醒了。', COLORS.important);
                if (ownsProduction) this.commitProductionRng();
                return { advanced: false, stillActive: false, reason: 'woken-nearby' };
            }
        } else if (this.asleep) {
            this.setAsleep(false, turnRng);
        }
        if (this.asleep || this.resting) {
            this.playerEndTurn(0, this.weather, turnRng);
            if (this.playerDeathPending()) {
                this.settlePlayerDeathFromWorldTurn();
                if (ownsProduction) this.commitProductionRng();
                return { advanced: false, stillActive: false, reason: 'dead' };
            }
            const outcome = this.endDMTurn(HOURS_PER_TURN, true, true, turnRng);
            if (outcome.contactFailure) return rollbackContact(outcome);
            this.autoTurnsAdvanced += 1;
            if (ownsProduction) this.commitProductionRng();
            if (this.blocked) return { advanced: true, stillActive: false, reason: 'blocked' };
            if (this.playerDeathPending() || (this.host.alive as unknown) === false)
                return { advanced: true, stillActive: false, reason: 'dead' };
            return { advanced: true, stillActive: this.asleep || this.resting };
        }
        const outcome = this.encounterCheck(this.currentHex, true, true, turnRng);
        if (outcome.contactFailure) return rollbackContact(outcome);
        if (ownsProduction) this.commitProductionRng();
        return { advanced: false, stillActive: false, reason: this.blocked ? 'blocked' : 'natural-stop' };
    }

    runAutoTurnLoop(rng: () => number = Math.random, maxSteps = 720): { ok: boolean; hoursAdvanced: number; stopReason: string; asleep: boolean; resting: boolean } {
        if (this.blocked || this.pendingWorldEncounter) return { ok: false, hoursAdvanced: 0, stopReason: 'blocked', asleep: this.asleep, resting: this.resting };
        const ownsProduction = rng === Math.random;
        const turnRng = this.turnRng(rng);
        const snap = turnRng.snapshot();
        const firstPlan = this.ai.planTurn(this.currentHex, this.host.conditions, this.timeOfDay, this.asleep,
            turnRng, (tile) => this.host.groundFor(tile.col, tile.row).length > 0, this.host.date.hour, this.playerName, this.aiPlayerInfo(),
                (tile) => this.host.groundTotalValue?.(tile.col, tile.row) ?? 0);
        if (firstPlan.block) {
            turnRng.restore(snap);
            const multi = this.multiAIContactIssue(firstPlan.block) != null;
            this.blockCreature(firstPlan.block);
            return { ok: false, hoursAdvanced: 0, stopReason: multi ? 'unsupported-contact' : 'blocked',
                asleep: this.asleep, resting: this.resting };
        }
        this.dmRunning = true;
        this.autoTurnsAdvanced = 0;
        // EndPlayerTurn(HOURS_PER_TURN) inside PlayerSleep/PlayerRest before DMRUNNING loop.
        this.playerEndTurn(0, this.weather, turnRng);
        if (this.playerDeathPending()) {
            this.settlePlayerDeathFromWorldTurn();
            this.dmRunning = false;
            this.lastRestStopReason = 'dead';
            if (ownsProduction) this.commitProductionRng();
            return { ok: false, hoursAdvanced: 0, stopReason: 'dead', asleep: this.asleep, resting: this.resting };
        }
        let reason = 'natural-stop';
        let steps = 0;
        while (steps < maxSteps) {
            steps++;
            const r = this.stepAutoTurnOnce(turnRng, steps === 1 ? firstPlan : undefined);
            if (!r.stillActive) {
                reason = r.reason ?? 'natural-stop';
                break;
            }
            if (steps >= maxSteps) reason = 'step-cap';
        }
        this.dmRunning = false;
        this.lastRestStopReason = reason;
        if (reason === 'step-cap') {
            this.noteOnce('睡眠/休息自动循环达到安全步数上限(720小时)，已暂停自动推进；可手动唤醒或停止休息。');
        }
        if (ownsProduction) this.commitProductionRng();
        return { ok: reason !== 'dead' && reason !== 'blocked', hoursAdvanced: this.autoTurnsAdvanced, stopReason: reason, asleep: this.asleep, resting: this.resting };
    }

    // PlayState.PlayerSleep (lines 1931-1952). campPanelOpen mirrors m_nGameState != GAMESTATE_GAMEREADY.
    playerSleep(campPanelOpen: boolean, rng: () => number = Math.random): { ok: boolean; openedCamp?: boolean; reason?: string; hoursAdvanced?: number; asleep?: boolean; stopReason?: string } {
        if (this.host.alive === false) {
            this.emit('角色已死亡，无法睡眠。', COLORS.bad);
            return { ok: false, reason: 'dead' };
        }
        if (this.blocked || this.pendingWorldEncounter) {
            this.emit('当前有未结算的遭遇/阻塞，无法睡眠。', COLORS.bad);
            return { ok: false, reason: 'blocked' };
        }
        if (!this.asleep && !campPanelOpen) {
            // Original first click on map HUD opens Camp panel and returns without sleeping.
            return { ok: true, openedCamp: true };
        }
        const ownsProduction = rng === Math.random;
        const turnRng = this.turnRng(rng);
        if (!this.asleep) {
            const snap = turnRng.snapshot();
            const preflight = this.ai.planTurn(this.currentHex, this.host.conditions, this.timeOfDay, true, turnRng,
                (tile) => this.host.groundFor(tile.col, tile.row).length > 0, this.host.date.hour, this.playerName, this.aiPlayerInfo(),
                (tile) => this.host.groundTotalValue?.(tile.col, tile.row) ?? 0);
            if (preflight.block) {
                turnRng.restore(snap);
                const multi = this.multiAIContactIssue(preflight.block) != null;
                this.blockCreature(preflight.block);
                return { ok: false, reason: multi ? 'unsupported-contact' : 'blocked', hoursAdvanced: 0, asleep: false };
            }
        }
        this.setAsleep(!this.asleep, turnRng);
        if (this.asleep) {
            const r = this.runAutoTurnLoop(turnRng);
            if (ownsProduction) this.commitProductionRng();
            return { ...r, openedCamp: false, reason: r.stopReason };
        }
        // PlayerSleep else branch: UpdatePlayer() -> EndTurn(0, weather).
        this.playerEndTurn(0, this.weather, turnRng);
        if (this.playerDeathPending()) {
            this.settlePlayerDeathFromWorldTurn();
            if (ownsProduction) this.commitProductionRng();
            return { ok: false, openedCamp: false, reason: 'dead', hoursAdvanced: 0, asleep: false };
        }
        if (ownsProduction) this.commitProductionRng();
        return { ok: true, openedCamp: false, reason: 'woke', hoursAdvanced: 0, asleep: false };
    }

    // PlayState.PlayerRest (lines 1913-1929).
    playerRest(campPanelOpen: boolean, rng: () => number = Math.random): { ok: boolean; openedCamp?: boolean; reason?: string; hoursAdvanced?: number; resting?: boolean; stopReason?: string } {
        if (this.host.alive === false) {
            this.emit('角色已死亡，无法休息。', COLORS.bad);
            return { ok: false, reason: 'dead' };
        }
        if (this.blocked || this.pendingWorldEncounter) {
            this.emit('当前有未结算的遭遇/阻塞，无法休息。', COLORS.bad);
            return { ok: false, reason: 'blocked' };
        }
        if (!this.resting && !campPanelOpen) {
            return { ok: true, openedCamp: true };
        }
        const ownsProduction = rng === Math.random;
        const turnRng = this.turnRng(rng);
        if (!this.resting) {
            const snap = turnRng.snapshot();
            const preflight = this.ai.planTurn(this.currentHex, this.host.conditions, this.timeOfDay, this.asleep, turnRng,
                (tile) => this.host.groundFor(tile.col, tile.row).length > 0, this.host.date.hour, this.playerName, this.aiPlayerInfo(),
                (tile) => this.host.groundTotalValue?.(tile.col, tile.row) ?? 0);
            if (preflight.block) {
                turnRng.restore(snap);
                const multi = this.multiAIContactIssue(preflight.block) != null;
                this.blockCreature(preflight.block);
                return { ok: false, reason: multi ? 'unsupported-contact' : 'blocked', hoursAdvanced: 0, resting: false };
            }
        }
        this.setResting(!this.resting);
        if (this.resting) {
            const r = this.runAutoTurnLoop(turnRng);
            if (ownsProduction) this.commitProductionRng();
            return { ok: r.ok, openedCamp: false, reason: r.stopReason, hoursAdvanced: r.hoursAdvanced, resting: r.resting, stopReason: r.stopReason };
        }
        this.playerEndTurn(0, this.weather, turnRng);
        if (this.playerDeathPending()) {
            this.settlePlayerDeathFromWorldTurn();
            if (ownsProduction) this.commitProductionRng();
            return { ok: false, openedCamp: false, reason: 'dead', hoursAdvanced: 0, resting: false };
        }
        if (ownsProduction) this.commitProductionRng();
        return { ok: true, openedCamp: false, reason: 'stopped-rest', hoursAdvanced: 0, resting: false };
    }

    // Manual wake button path (btnWake -> PlayerSleep when already Asleep).
    tryManualWake(rng: () => number = Math.random): boolean {
        const ownsProduction = rng === Math.random;
        const wakeRng = this.turnRng(rng);
        this.setAsleep(false, wakeRng);
        this.playerEndTurn(0, this.weather, wakeRng);
        if (this.playerDeathPending()) this.settlePlayerDeathFromWorldTurn();
        if (ownsProduction) this.commitProductionRng();
        return this.asleep;
    }

    // Creature.Exposure
    private exposure(hours: number, weather: WeatherState): void {
        const s = this.stats.stats;
        const adj = this.derivedStats;
        // Exposure lines 1156-1167 re-invokes MinSafeTemp/MaxSafeTemp setters, which use
        // objWeatherLast.bPrecip (the weather passed to Exposure).
        const wet = weather.bPrecip ? 15 + s.WetTempAdjustMod : 0;
        const adjMin = s.fMinSafeTemp + wet;
        const adjMax = s.fMaxSafeTemp + wet;
        const minSafe = Math.min(adjMin, this.coreTemp);
        if (weather.fTemp < minSafe) {
            this.coreTemp += (-s.fBodyInsulation / Math.exp((weather.fTemp - minSafe) / 40) + s.fBodyInsulation) * hours;
        } else {
            this.coreTemp += s.fPassiveRewarmPerHour * hours;
            if (weather.fTemp < adjMax && this.coreTemp > 98.6) this.coreTemp = 98.6;
        }
    }

    private setPointerCondition(
        pointer: 'hunger' | 'thirst' | 'rest' | 'load' | 'temp' | 'blood' | 'pain' | 'infection' | 'morality',
        nextId: number,
        stopsRest = true,
    ): void {
        const map = {
            hunger: 'hungerCond',
            thirst: 'thirstCond',
            rest: 'restCond',
            load: 'loadCond',
            temp: 'tempCond',
            blood: 'bloodCond',
            pain: 'painCond',
            infection: 'infectionCond',
            morality: 'moralityCond',
        } as const;
        const key = map[pointer];
        const oldId = this[key];
        if (oldId === nextId) return;
        if (this.hasCondition(oldId)) {
            this.rawRemove(oldId);
            if (!this.conditionQueueActive) this.host.applyPointerConditionFields?.(oldId, -1);
        }
        this[key] = nextId;
        if (stopsRest && this.m_bResting) this.setResting(false);
        if (!this.hasCondition(nextId)) {
            this.rawAdd(nextId);
            if (!this.conditionQueueActive) {
                this.host.applyPointerConditionFields?.(nextId, 1);
                const def = this.host.data.conditions.get(nextId);
                if (def?.fatal) this.host.onFatalCondition?.(nextId);
                const desc = def?.desc ?? '';
                if (desc) this.emit(desc.replace(/<us>/gi, this.playerName));
            }
        }
        this.recomputeStats();
    }

    // Creature.UpdateStatus thresholds (condition pointers + state conditions).
    updateStatus(): void {
        const s = this.stats.stats;
        for (const [threshold, id] of RESTED_STATES) {
            if (this.sleepDebt >= threshold) {
                this.setPointerCondition('rest', id);
                break;
            }
        }
        for (const [threshold, id] of HUNGER_STATES) {
            if (this.foodDebt >= threshold) {
                this.setPointerCondition('hunger', id);
                break;
            }
        }
        for (const [threshold, id] of THIRST_STATES) {
            if (this.waterDebt >= threshold) {
                this.setPointerCondition('thirst', id);
                break;
            }
        }
        const loadStates: [number, number][] = [
            [1, 56],
            [2, 55],
            [4, 54],
            [Number.POSITIVE_INFINITY, 102],
        ];
        for (const [ratio, id] of loadStates) {
            if (this.encumberance >= s.m_fEncumberanceLimit / ratio) {
                this.setPointerCondition('load', id);
                break;
            }
        }
        const coreStates: [number, number][] = [
            [108.6, 15],
            [106, 14],
            [102, 13],
            [100, 570],
            [96.1, 63],
            [90.1, 12],
            [82.1, 11],
            [68.1, 10],
            [0.1, 9],
        ];
        for (const [threshold, id] of coreStates) {
            if (this.coreTemp >= threshold) {
                this.setPointerCondition('temp', id);
                break;
            }
        }
        // aBloodStates / aPainStates / aInfectionStates thresholds (Creature.
        // Initialize + UpdateStatus; IDs 173-184).
        const bloodRatio = this.blood / (this.host.vitalsBase?.blood ?? 1);
        const painRatio = this.pain / (this.host.vitalsBase?.pain ?? 1);
        const immuneRatio = this.immune / (this.host.vitalsBase?.immune ?? 1);
        if (bloodRatio >= 0.66) this.setPointerCondition('blood', 173);
        else if (bloodRatio >= 0.33) this.setPointerCondition('blood', 174);
        else if (bloodRatio >= 0.1) this.setPointerCondition('blood', 175);
        else this.setPointerCondition('blood', 176);
        if (painRatio >= 0.75) this.setPointerCondition('pain', 177);
        else if (painRatio >= 0.5) this.setPointerCondition('pain', 178);
        else if (painRatio >= 0.25) this.setPointerCondition('pain', 179);
        else this.setPointerCondition('pain', 180);
        if (immuneRatio >= 0.65) this.setPointerCondition('infection', 181);
        else if (immuneRatio >= 0.35) this.setPointerCondition('infection', 182);
        else if (immuneRatio >= 0.05) this.setPointerCondition('infection', 183);
        else this.setPointerCondition('infection', 184);
        // aMoralityStates block (Creature.as:1442-1456) does not stop Resting.
        if (s.m_nMorality >= 3) this.setPointerCondition('morality', 862, false);
        else if (s.m_nMorality >= -3) this.setPointerCondition('morality', 861, false);
        else this.setPointerCondition('morality', 863, false);
    }

    restoreSleepFlags(s: { asleep: boolean; hoursSlept: number; resting: boolean; floatyText?: string }): void {
        this.asleep = s.asleep;
        this.hoursSlept = s.hoursSlept;
        this.m_bResting = s.resting;
        if (s.floatyText !== undefined) this.floatyText = s.floatyText;
        this.recomputeStats();
    }

    // Mirrors direct assignment to Creature.fSleepQuality setter (m_fSleepQuality = v):
    // future condition add/remove deltas still apply relative to the assigned value.
    setSleepQualityOverride(v: number | null): void {
        this.sleepQualityOverride = v;
        this.sleepQualityManual = null;
        if (v != null) {
            const raw = computePlayerStats(this.host.data, this.host.conditions, this.host.activeCampExtraMods?.());
            this.sleepQualityManual = { value: v, baseSum: raw.stats.fSleepQuality - 1 };
        }
        this.recomputeStats();
    }

    exposureForProbe(hours: number, weather: WeatherState): void {
        this.exposure(hours, weather);
    }

    // Direct Creature.EndTurn(hours, weather) on the current date (probe semantics,
    // e.g. survival.json/dynamic.json where objDate is not advanced by the probe).
    playerEndTurnForProbe(hours: number, weather: WeatherState | null, rng: () => number = Math.random): void {
        this.playerEndTurn(hours, weather, rng);
    }

    // PlayState.UpdateDate + WeatherNode.UpdateWeather + FlxHexmap.SwapImage
    updateDate(rng: () => number = Math.random): void {
        this.weather = this.weatherSim.updateWeather(this.host.date, rng);
        const tod = getTimeOfDayHour(this.host.date.hour);
        if (tod !== this.prevTimeOfDay) {
            this.prevTimeOfDay = tod;
            this.timeOfDay = tod;
            this.emit('现在是 ' + timeOfDayString(this.host.date));
        }
        if (tod !== this.sheetIndex) {
            this.sheetIndex = tod;
            this.updateVisibility(this.currentHex, rng);
        }
    }

    // Isolated condition-duration probe: deliberately bypasses AI/EncounterCheck;
    // never exposed as the user-facing world turn action.
    advanceTurnForTest(hours: number): void {
        this.advanceDate(hours);
        this.updateDate();
        this.playerEndTurn(hours, this.weather, Math.random);
        this.centerCameraOnHex(this.currentHex);
        this.updateStatus();
    }

    // PlayState.EndPlayerTurn(hours) followed by DMRUNNING/EndDMTurn settlement.
    private productionView(): TurnRng {
        if (!this.productionTape || this.productionTapeSource !== Math.random) {
            this.productionTape = markProductionRng(makeTurnRng(() => Math.random()));
            this.productionTapeSource = Math.random;
        }
        const view = makeRngView(this.productionTape);
        markProductionRng(view);
        this.productionViews.add(view);
        return view;
    }

    private isProductionRoll(roll: () => number): boolean {
        return roll === Math.random || this.productionViews.has(roll as object) ||
            isProductionRng(roll);
    }

    private commitProductionRng(): void {
        this.productionTape?.commit?.();
    }

    private turnRng(source: () => number): TurnRng {
        if (typeof (source as TurnRng).rewind === 'function') return source as TurnRng;
        if (source === Math.random) return this.productionView();
        return makeTurnRng(source);
    }

    private playerDeathPending(): boolean {
        if (this.host.gameOver) return false;
        if (this.host.alive === false) return true;
        const data = this.host.data;
        if ([...this.host.conditions].some(([id, n]) => n > 0 && data.conditions.get(id)?.fatal)) return true;
        return !(this.host.vitals.blood > 0);
    }

    private settlePlayerDeathFromWorldTurn(): BattlePlayerDeathSettlement | null {
        if (!this.playerDeathPending()) return null;
        const result = this.runCombatTransactionPlayerDeath([]);
        return result.settlement;
    }

    endTurn(rng: () => number = Math.random): void {
        if (this.blocked || this.pendingWorldEncounter) return;
        if (this.host.alive === false) {
            this.emit('角色已死亡，回合推进已停止。', COLORS.bad);
            return;
        }
        if (this.asleep) return; // Space / BtnEndTurn while Asleep in DMRUNNING does nothing.
        if (this.resting) {
            this.setResting(false);
            return;
        }
        const ownsProduction = rng === Math.random;
        const turnRng = this.turnRng(rng);
        const snap = turnRng.snapshot();
        const plan = this.ai.planTurn(this.currentHex, this.host.conditions, this.timeOfDay, this.asleep,
            turnRng, (tile) => this.host.groundFor(tile.col, tile.row).length > 0, this.host.date.hour, this.playerName, this.aiPlayerInfo(),
                (tile) => this.host.groundTotalValue?.(tile.col, tile.row) ?? 0);
        if (plan.block) {
            turnRng.restore(snap);
            this.blockCreature(plan.block);
            return;
        }
        const worldBefore = this.captureCombatWorldSnapshot();
        const saveRawBefore = this.captureSaveRawForRollback();
        const messagesBefore = this.messages.length;
        const unsupportedBefore = this.unsupported.length;
        let contactFailure: EncounterCheckOutcome | null = null;
        this.dmRunning = true;
        try {
            this.playerEndTurn(0, this.weather, turnRng);
            const aiNow = this.host.gameNowMs?.() ?? 0;
            this.ai.applyPlan(plan, aiNow);
            if (plan.steps.length) this.mapVersion++;
            const aiEncounters = this.processAIEncounterQueues(turnRng, aiNow);
            if (!aiEncounters.ok) contactFailure = { contactFailure: true, reason: aiEncounters.reason };
            else {
                const outcome = this.endDMTurn(HOURS_PER_TURN, true, true, turnRng);
                if (outcome.contactFailure) contactFailure = outcome;
            }
        } finally {
            this.dmRunning = false;
        }
        if (contactFailure) {
            this.restoreCombatWorldSnapshot(worldBefore);
            this.restoreSaveRawForRollback(saveRawBefore);
            turnRng.restore(snap);
            if (this.messages.length > messagesBefore) this.messages.splice(messagesBefore);
            if (this.unsupported.length > unsupportedBefore) this.unsupported.splice(unsupportedBefore);
            const message = `未实现: ${contactFailure.reason ?? '不支持的接触'}，本次回合已完整回滚。`;
            this.emit(message, COLORS.bad);
        } else if (ownsProduction) {
            this.commitProductionRng();
        }
    }

    private advanceDate(hours: number): void {
        const d = this.host.date;
        d.hour += hours;
        while (d.hour >= 24) {
            d.hour -= 24;
            d.day += 1;
            const days = daysInMonthLocal(d.year, d.month);
            if (d.day > days) {
                d.day = 1;
                d.month += 1;
                if (d.month > 12) {
                    d.month = 1;
                    d.year += 1;
                }
            }
        }
    }

    private endDMTurn(hours: number, _weatherFlag: boolean, _creaturesFlag: boolean,
        rng: () => number = Math.random): EncounterCheckOutcome {
        const oldDay = this.host.date.day;
        this.advanceDate(hours);
        this.updateDate(rng);
        this.centerCameraOnHex(this.currentHex);
        const last = this.messages[this.messages.length - 1];
        if (!last || last.text !== END_TURN_MSG) this.emit(END_TURN_MSG);
        this.playerEndTurn(hours, this.weather, rng);
        if (this.playerDeathPending()) {
            this.settlePlayerDeathFromWorldTurn();
            this.turns += 1;
            return { contactFailure: false };
        }
        // EndDMTurn lines 1456-1475: TimeDegrade on ground and camp contents of visible hexes.
        this.host.onEndDMTurnTimeDegrade?.();
        this.ai.decayScent(hours, this.weather?.bPrecip ?? false);
        if (_creaturesFlag) {
            const refusal = this.ai.endTurn(hours, this.weather ?? undefined, this.host.gameNowMs?.() ?? 0, rng);
            if (refusal) this.noteOnce(`生物 EndTurn 阻断: ${refusal}`);
        }
        if (oldDay !== this.host.date.day && !this.hasCondition(COND_RESTOCK)) {
            const restock = this.restockShops(rng);
            this.queueConditionAdd(COND_RESTOCK, rng);
            this.recomputeStats();
            if (!restock.ok) {
                this.emit(`商店补货失败: ${restock.reason ?? '未知错误'}，已完整回滚。`, COLORS.bad);
                this.noteOnce(`商店补货(RestockShops)失败并回滚: ${restock.reason ?? '未知错误'}`);
            }
        }
        // EndDMTurn line 1476 CheckRecipe via hook on world refresh.
        const outcome = this.encounterCheck(this.currentHex, false, true, rng);
        this.turns += 1;
        return outcome;
    }

    // PlayState.CenterCamera + FlxCamera.focusOn integer scroll.
    centerCameraOnHex(hex: HexTile): void {
        const imgW = 100;
        const imgH = 77;
        const imgX = hex.x + (TILE_W - imgW) / 2;
        const imgY = hex.y + (TILE_H - imgH) / 2;
        const targetX = imgX + imgW / 2;
        const targetY = imgY + imgH / 2 + CAM_MSG_MINHEIGHT / 2;
        this.camera.sprX = Math.min(Math.max(targetX, SCREEN_W / 2), this.grid.widthPx - SCREEN_W / 2);
        this.camera.sprY = Math.min(
            Math.max(targetY, SCREEN_H / 2),
            this.grid.heightPx - SCREEN_H / 2 + CAM_MSG_MINHEIGHT,
        );
        this.camera.scrollX = Math.trunc(this.camera.sprX + 0.5 - SCREEN_W / 2);
        this.camera.scrollY = Math.trunc(this.camera.sprY + 0.5 - SCREEN_H / 2);
    }

    // Keyboard camera pan (KeyHandler moves sprCamera via MoveCamera).
    moveCamera(dx: number, dy: number): void {
        const newX = Math.min(Math.max(this.camera.sprX + dx, SCREEN_W / 2), this.grid.widthPx - SCREEN_W / 2);
        const newY = Math.min(
            Math.max(this.camera.sprY + dy, SCREEN_H / 2),
            this.grid.heightPx - SCREEN_H / 2 + CAM_MSG_MINHEIGHT,
        );
        this.camera.sprX = newX;
        this.camera.sprY = newY;
        this.camera.scrollX = Math.trunc(newX + 0.5 - SCREEN_W / 2);
        this.camera.scrollY = Math.trunc(newY + 0.5 - SCREEN_H / 2);
    }

    worldToScreen(tile: HexTile): { x: number; y: number } {
        return { x: tile.x - this.camera.scrollX, y: tile.y - this.camera.scrollY };
    }

    screenToWorld(x: number, y: number): { x: number; y: number } {
        return { x: x + this.camera.scrollX, y: y + this.camera.scrollY };
    }

    // MouseHandler hover portion: hex under point + txtHexInfo update.
    setHovered(tile: HexTile | null): void {
        this.hoveredHex = tile;
        if (!tile) return;
        let visible = tile.exploredState < 2;
        if (tile !== this.currentHex && !canSeeHex(tile, this.stats.stats.fMinLightLevel, this.timeOfDay)) visible = false;
        if (!visible) return;
        let text = tile.type.desc;
        if (tile.type.passable) text += '\n行动花费: ' + tile.type.terrainCost;
        else text += '\n不能通过';
        if (hexDistance({ x: tile.col, y: tile.row }, { x: this.currentHex.col, y: this.currentHex.row }) <= 1 &&
            tile.scent > this.stats.stats.m_fTrackingThreshold && tile.scentOwner) {
            const creature = this.ai.creatures.find((c) => tile.scentOwner === `ai:${c.id}`);
            const name = tile.scentOwner === 'player' ? this.playerName : creature ? this.host.data.creatures.templates.get(creature.templateId)?.namePublic : null;
            if (name) text += '\n痕迹: ' + name;
        }
        if (this.hexInfo.text !== text) {
            this.hexInfo.text = text;
            this.hexInfo.y = 625 - textHeight(text, this.hexInfo.width);
            this.hexInfo.forHex = { x: tile.col, y: tile.row };
        }
    }

    highlightInfo(): { visible: boolean; image: string; x: number; y: number } | null {
        const tile = this.hoveredHex;
        if (!tile) return null;
        const valid =
            hexDistance({ x: tile.col, y: tile.row }, { x: this.currentHex.col, y: this.currentHex.row }) === 1 &&
            tile.type.passable &&
            this.movesLeft > 0;
        return { visible: true, image: valid ? 'HexHilight.png' : 'HexHilightInvalid.png', x: tile.x, y: tile.y };
    }

    // HUD button actions
    toggleRun(): void {
        if (this.blocked) return;
        if (this.hasCondition(COND_RUN)) {
            this.rawRemove(COND_RUN);
            this.recomputeStats();
        } else if (this.reserveRemaining > 0) {
            this.rawAdd(COND_RUN);
            this.recomputeStats();
            const desc = this.host.data.conditions.get(COND_RUN)?.desc ?? '';
            if (desc) this.emit(desc.replace(/<us>/gi, this.playerName));
        }
    }

    toggleHide(): void {
        if (this.blocked) return;
        if (this.hasCondition(COND_HIDDEN) || this.hasCondition(COND_HIDDEN_MOVING)) {
            this.rawRemove(COND_HIDDEN);
            this.rawRemove(COND_HIDDEN_MOVING);
            this.recomputeStats();
            this.emit('玩家停止隐匿.');
        } else {
            this.movesLeft -= 1;
            const id = this.hasCondition(122) ? COND_HIDDEN_MOVING : COND_HIDDEN;
            this.rawAdd(id);
            this.recomputeStats();
            this.emit('玩家开始隐匿.');
        }
    }

    hideTracks(): void {
        if (this.blocked) return;
        if (this.hasCondition(51)) this.currentHex.scent *= 0.1;
        else this.currentHex.scent *= 0.5;
        this.movesLeft -= 1;
        this.emit('玩家隐藏痕迹.');
    }

    toggleSpy(): void {
        if (this.blocked) return;
        this.spyMode = !this.spyMode;
    }

    syncMapReveals(): void {
        let changed = false;
        for (const key of this.host.revealedHexes) {
            const [x, y] = key.split(',').map(Number);
            const tile = this.grid.getTile(x, y);
            if (tile && tile.exploredState === 2) {
                tile.exploredState = 1;
                changed = true;
            }
        }
        const next = new Map<string, string>();
        for (const [key, label] of this.host.mapLabels) {
            if (label !== '') next.set(key, label);
        }
        for (const key of [...this.labels.keys()]) {
            if (!next.has(key)) {
                this.labels.delete(key);
                changed = true;
            }
        }
        for (const [key, label] of next) {
            if (this.labels.get(key) !== label) {
                this.labels.set(key, label);
                changed = true;
            }
        }
        if (changed) this.mapVisualVersion += 1;
    }

    creatureName(c: MapCreature): string {
        const def = this.host.data.creatures.templates.get(c.templateId);
        if (!def) return '';
        return c.conditions.includes(504) ? def.namePrivate : def.namePublic;
    }

    private creatureStatus(c: MapCreature): string {
        const counts = conditionCountMap(c.conditions);
        const lines: string[] = [];
        for (const [id, count] of counts) {
            if (count <= 0) continue;
            const def = this.host.data.conditions.get(id);
            if (def?.displayOther) lines.push(def.name);
        }
        return lines.join('\n');
    }

    private playerStatus(): string {
        const lines: string[] = [];
        for (const [id, count] of this.host.conditions) {
            if (count <= 0) continue;
            const def = this.host.data.conditions.get(id);
            if (def?.displayOther) lines.push(def.name);
        }
        return lines.join('\n');
    }

    private playerWeaponName(): string {
        const mode = this.currentAttackMode;
        if (!mode) return '';
        if (mode.itemUid != null) {
            const item = this.host.inv.items.get(mode.itemUid);
            if (item) return item.desc;
        }
        return mode.name;
    }

    private creatureWeaponName(c: MapCreature): string {
        const eq = c.equipment;
        const mode = eq ? (eq.attackModes[eq.currentAttackModeIndex] ?? eq.equippedAttackMode) : null;
        if (mode) {
            if (mode.itemUid != null) {
                const item = eq?.inventory.items.find((it) => it.uid === mode.itemUid);
                if (item?.desc) return item.desc;
            }
            return mode.name;
        }
        const def = this.host.data.creatures.templates.get(c.templateId);
        const baseId = def?.attackModeIds[0];
        const base = baseId != null ? this.host.data.creatures.attackModes.get(baseId) : null;
        return base?.name ?? '';
    }

    creatureSeesPlayer(c: MapCreature): boolean {
        return this.aiSeesPlayer(c);
    }

    playerPopupText(): string {
        const status = this.playerStatus();
        const weapon = this.playerWeaponName();
        const hidden = this.hasCondition(120) || this.hasCondition(121);
        return this.playerName
            + '\n当前状态:  ' + status
            + '\n当前武器: ' + weapon
            + '\n潜行： ' + (hidden ? 'true' : 'false');
    }

    creaturePopupText(c: MapCreature): string {
        const name = this.creatureName(c);
        if (!c.spied) return name;
        const detailed = hexDistance({ x: c.col, y: c.row }, { x: this.currentHex.col, y: this.currentHex.row }) <= 1 ||
            this.hasCondition(34) || this.hasCondition(35);
        let text = name;
        if (detailed) {
            text += '\n当前状态:  ' + this.creatureStatus(c);
            text += '\n当前武器: ' + this.creatureWeaponName(c);
        }
        text += '\nActivity: ' + c.activity;
        if (detailed) text += '\nSees Player: ' + (this.aiSeesPlayer(c) ? 'Yes' : 'Not yet');
        return text;
    }

    spyClick(hex: HexTile, creatureId?: number): boolean {
        if (!this.spyMode || this.blocked) return false;
        if (hex.exploredState !== 0) return false;
        if (creatureId != null) {
            const c = this.ai.at(hex).find((v) => v.id === creatureId);
            if (c) {
                this.movesLeft -= 1;
                c.spied = true;
                this.spyMode = false;
                this.emit('玩家侦测 ' + this.creatureName(c) + '.');
                return true;
            }
        }
        this.movesLeft -= 1;
        this.spyMode = false;
        this.emit('玩家侦测 ' + hex.type.name + '.');
        return true;
    }

    toggleMessageCollapsed(): void {
        this.messageCollapsed = !this.messageCollapsed;
    }

    // Bar display data for GUITintBar.UpdateBars / UpdatePlayerUI.
    bars(): Record<'hunger' | 'thirst' | 'sleep' | 'load' | 'bodyTemp' | 'ambient' | 'wound', BarInfo> {
        const condName = (id: number, fallback: string) => this.host.data.conditions.get(id)?.name ?? fallback;
        const computeBar = (value: number, thresholds: number[], colors: number[]): { width: number; color: number } => {
            const t = thresholds.slice();
            if (t.length >= 3) {
                for (let i = 0; i < t.length - 1; i++) {
                    if (t[i] < t[0]) t[i] = t[0];
                    if (t[i] > t[t.length - 1]) t[i] = t[t.length - 1];
                }
            }
            let v = value;
            if (v < t[0]) v = t[0];
            else if (v > t[t.length - 1]) v = t[t.length - 1];
            let ratio = (v - t[0]) / (t[t.length - 1] - t[0]);
            if (Number.isNaN(ratio)) ratio = 0;
            const total = 59 - 2 - 4;
            const width = Math.trunc(1 + ratio * (total - 1));
            let colorIndex = colors.length - 1;
            for (let i = t.length - 1; i >= 0; i--) {
                let ok = v >= t[i];
                if (t[i] < 0 && i > 0) ok = v > t[i];
                if (ok) {
                    colorIndex = Math.min(i, colors.length - 1);
                    break;
                }
            }
            return { width: Math.max(1, width), color: colors[colorIndex] };
        };
        const colors4 = [0xffd80001, 0xfff96100, 0xfff6d000, 0xff88fd01];
        const colors3 = [0xfff96100, 0xfff6d000, 0xff88fd01];
        const hunger = computeBar(-this.foodDebt, [-168, -84, -56, -42, 0], colors4);
        const thirst = computeBar(-this.waterDebt, [-72, -36, -24, -18, 0], colors4);
        const sleep = computeBar(-this.sleepDebt, [-288, -144, -96, 0], colors3);
        const s = this.stats.stats;
        const limit = s.m_fEncumberanceLimit < 1 ? this.encumberance : s.m_fEncumberanceLimit;
        const load = computeBar(-this.encumberance, [-limit, -limit / 2, -limit / 4, -limit / Number.POSITIVE_INFINITY], colors3);
        const adj = this.derivedStats;
        const bodyThresholds = this.coreTemp <= 98.6 ? [67.1, 68.1, 82.1, 90.1, 96.1] : [-108.6, -106, -102, -100, -96.1];
        const bodyValue = this.coreTemp <= 98.6 ? this.coreTemp : -this.coreTemp;
        const body = computeBar(bodyValue, bodyThresholds, colors4);
        const span = adj.fAdjMaxSafeTemp - adj.fAdjMinSafeTemp;
        const minAdj = adj.fAdjMinSafeTemp;
        const maxAdj = adj.fAdjMaxSafeTemp;
        const ambient = computeBar(this.weather?.fTemp ?? 0, [minAdj - span * 3, minAdj, maxAdj, maxAdj + span * 3], [
            0xff53b1ed, 0xffcbc9be, 0xffed2d0e,
        ]);
        let healthRatio = 1;
        let woundLabel = '健康';
        if (this.blood < healthRatio) {
            healthRatio = this.blood;
            woundLabel = '失血';
        }
        if (this.immune < healthRatio) {
            healthRatio = this.immune;
            woundLabel = '生病';
        }
        if (this.pain < healthRatio) {
            healthRatio = this.pain;
            woundLabel = '疼痛';
        }
        const wound = computeBar(healthRatio, [0, 0.25, 0.5, 0.75, 1], colors4);
        const mk = (label: string, b: { width: number; color: number }): BarInfo => ({
            label,
            fill: b.width,
            width: 53,
            color: b.color,
            arrow: 'green',
        });
        return {
            hunger: mk(condName(this.hungerCond, '饱腹'), hunger),
            thirst: mk(condName(this.thirstCond, '润泽'), thirst),
            sleep: mk(condName(this.restCond, '精神'), sleep),
            load: mk(condName(this.loadCond, '轻便'), load),
            bodyTemp: mk(condName(this.tempCond, '舒适'), body),
            ambient: mk('温度:', ambient),
            wound: mk(woundLabel, wound),
        };
    }
}

function daysInMonthLocal(year: number, month: number): number {
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month === 2) {
        const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
        return leap ? 29 : 28;
    }
    return days[month - 1] ?? 30;
}

export type { DateParts, HexTile, WeatherState };
