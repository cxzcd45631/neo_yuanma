export const CURRENT_PORT_SAVE_VERSION = 2;
export const MIN_SUPPORTED_PORT_SAVE_VERSION = 1;

export type SaveMigrationStep = { from: number; to: number; changes: string[] };

export type SaveUnknownKeyLists = {
    topLevel: string[];
    meta: string[];
    map: string[];
    snapshot: string[];
};

export type SaveMigrationMeta = {
    schema: 2;
    history: SaveMigrationStep[];
    defaultsApplied: string[];
    unknownKeys: SaveUnknownKeyLists;
};

export type PreservedSaveFields = {
    topLevel: Record<string, unknown>;
    meta: Record<string, unknown>;
    map: Record<string, unknown>;
    snapshot: Record<string, unknown>;
};

export type SaveMigrationReport = {
    fromVersion: number;
    toVersion: number;
    migrated: boolean;
    steps: SaveMigrationStep[];
    defaultsApplied: string[];
    unknownKeys: SaveUnknownKeyLists;
};

export type SaveMigrationOutcome =
    | {
        ok: true;
        data: Record<string, unknown>;
        report: SaveMigrationReport;
        migration: SaveMigrationMeta;
        preserved: PreservedSaveFields;
    }
    | { ok: false; reason: string };

export const KNOWN_TOP_LEVEL_KEYS = [
    'portSaveVersion', 'savedAt', 'meta', 'map', 'snapshot', 'messages', 'unsupportedWorld', 'migration',
] as const;

export const KNOWN_META_KEYS = ['playerName', 'skills', 'traits', 'knownRecipeIds', 'startHex'] as const;

export const KNOWN_MAP_KEYS = ['name', 'width', 'height', 'codes'] as const;

export const KNOWN_SNAPSHOT_KEYS = [
    'date', 'turns', 'movesLeft', 'reserveRemaining', 'asleep', 'hoursSlept', 'lastSleepQualityUsed',
    'resting', 'detectionLevel', 'floatyText', 'lastRestStopReason', 'autoTurnsAdvanced',
    'sleepQualityOverride', 'sleepQualityManual', 'weather', 'weatherLast', 'timeOfDay', 'sheetIndex',
    'prevTimeOfDay', 'conditions', 'conditionStartMs', 'crippled', 'immunities', 'visited', 'visits',
    'transitions', 'leftFacility', 'randTriggerAreas', 'vitals', 'vitalsBase', 'alive', 'deathReason',
    'startDate', 'gameStats', 'gameOver', 'morale', 'money', 'revealedHexes', 'mapLabels',
    'teleportTrail', 'inv', 'wounds', 'woundAudit', 'ai', 'battle', 'battleEntry', 'battleLastAttempt',
    'battleLastCheck', 'battleLastExchange', 'battleLastAIAttack', 'battleLastMovement', 'battleLastExit',
    'battleLastOrderAudit', 'battleLastDeathAudit', 'battleLastAIDeath', 'battleLastPlayerDeath',
    'battleLastAISelection', 'battleLastExchangeOrder', 'battleLastResponse', 'battleLastQueue',
    'hostileBattleQueueAudit', 'battleRoundLog', 'combatEncounterQueue', 'playerFactionRep', 'blocked',
    'pendingEncounters', 'pendingWorldEncounter', 'remainingTriggers', 'consumedTriggers', 'attackModeKey',
    'knownAttackModeKeys', 'currentHex', 'mapVersion', 'lastMove', 'visibleTiles', 'exploredTiles',
    'tileScavenge', 'scavTutorialSeen', 'playerLeader', 'skills', 'traits', 'knownRecipeIds', 'startHex',
    'camera', 'tileScents', 'pointerConditions', 'engineUnsupported', 'unsupportedWorld',
] as const;

const SNAPSHOT_DEFAULTS: [string, unknown][] = [
    ['conditionStartMs', []],
    ['crippled', []],
    ['immunities', []],
    ['visited', []],
    ['visits', []],
    ['transitions', []],
    ['leftFacility', false],
    ['randTriggerAreas', []],
    ['teleportTrail', []],
    ['revealedHexes', []],
    ['mapLabels', []],
    ['woundAudit', []],
    ['battle', null],
    ['battleEntry', null],
    ['blocked', null],
    ['pendingEncounters', []],
    ['pendingWorldEncounter', null],
    ['remainingTriggers', []],
    ['consumedTriggers', []],
    ['knownAttackModeKeys', []],
    ['combatEncounterQueue', []],
    ['playerFactionRep', []],
    ['battleRoundLog', []],
    ['tileScavenge', []],
    ['scavTutorialSeen', false],
    ['tileScents', []],
    ['engineUnsupported', []],
    ['unsupportedWorld', []],
    ['lastMove', null],
    ['gameStats', null],
    ['gameOver', null],
    ['sleepQualityManual', null],
];

const AI_DEFAULTS: [string, unknown][] = [
    ['conditions', []],
    ['conditionStartMs', {}],
    ['immunities', []],
    ['factionRep', []],
    ['waypoints', []],
    ['encounterQueue', []],
    ['lastFail', null],
    ['initialWound', null],
    ['wounds', null],
    ['equipment', null],
    ['spied', false],
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function unknownKeysOf(obj: Record<string, unknown>, known: readonly string[]): string[] {
    const knownSet = new Set(known);
    return Object.keys(obj).filter((key) => !knownSet.has(key)).sort();
}

function pickKeys(obj: Record<string, unknown>, keys: string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = cloneJson(obj[key]);
    return out;
}

function normalizeHistory(raw: unknown): SaveMigrationStep[] | null {
    if (raw == null) return [];
    if (!Array.isArray(raw)) return null;
    const steps: SaveMigrationStep[] = [];
    for (const entry of raw) {
        if (!isPlainObject(entry)) return null;
        if (!Number.isInteger(entry.from) || !Number.isInteger(entry.to)) return null;
        if (!Array.isArray(entry.changes) || !entry.changes.every((c) => typeof c === 'string')) return null;
        steps.push({ from: entry.from as number, to: entry.to as number, changes: [...(entry.changes as string[])] });
    }
    return steps;
}

function normalizeMigrationMeta(raw: unknown, report: SaveMigrationReport): SaveMigrationMeta | string {
    if (raw == null) {
        return { schema: 2, history: [], defaultsApplied: [], unknownKeys: report.unknownKeys };
    }
    if (!isPlainObject(raw)) return '存档迁移元数据结构非法';
    if (raw.schema != null && raw.schema !== 2) return `存档迁移元数据 schema ${String(raw.schema)} 不受支持`;
    const history = normalizeHistory(raw.history);
    if (!history) return '存档迁移历史结构非法';
    const defaults = raw.defaultsApplied == null
        ? []
        : Array.isArray(raw.defaultsApplied) && raw.defaultsApplied.every((v) => typeof v === 'string')
            ? [...(raw.defaultsApplied as string[])] : null;
    if (!defaults) return '存档迁移默认值记录结构非法';
    const unknown = raw.unknownKeys;
    if (unknown != null && !isPlainObject(unknown)) return '存档迁移未知字段记录结构非法';
    return {
        schema: 2,
        history,
        defaultsApplied: defaults.length ? defaults : [...report.defaultsApplied],
        unknownKeys: report.unknownKeys,
    };
}

export function migratePortSaveObject(rawObj: unknown): SaveMigrationOutcome {
    if (!isPlainObject(rawObj)) return { ok: false, reason: '存档缺少 objSG 数据' };
    const version = rawObj.portSaveVersion;
    if (typeof version !== 'number' || !Number.isInteger(version))
        return { ok: false, reason: '存档版本不支持或缺失 portSaveVersion' };
    if (version < MIN_SUPPORTED_PORT_SAVE_VERSION)
        return { ok: false, reason: `存档版本 ${version} 过旧且不受支持` };
    if (version > CURRENT_PORT_SAVE_VERSION)
        return { ok: false, reason: `存档版本 ${version} 高于当前支持版本 ${CURRENT_PORT_SAVE_VERSION}，未支持迁移` };
    let data: Record<string, unknown>;
    try {
        data = cloneJson(rawObj);
    } catch {
        return { ok: false, reason: '存档包含无法序列化的数据，迁移失败' };
    }
    if (!isPlainObject(data.snapshot)) return { ok: false, reason: '存档缺少世界快照' };

    const steps: SaveMigrationStep[] = [];
    const defaultsApplied: string[] = [];
    const applyDefaults = (target: Record<string, unknown>, defaults: [string, unknown][], prefix: string) => {
        for (const [key, value] of defaults) {
            if (target[key] !== undefined) continue;
            target[key] = cloneJson(value);
            defaultsApplied.push(prefix + key);
        }
    };

    if (version === 1) {
        const snap = data.snapshot as Record<string, unknown>;
        const changes: string[] = [];
        applyDefaults(snap, SNAPSHOT_DEFAULTS, 'snapshot.');
        const ai = snap.ai;
        if (isPlainObject(ai) && Array.isArray(ai.creatures)) {
            for (let i = 0; i < ai.creatures.length; i++) {
                const c = ai.creatures[i];
                if (!isPlainObject(c)) continue;
                applyDefaults(c, AI_DEFAULTS, `snapshot.ai.creatures[${i}].`);
            }
        }
        if (data.messages === undefined) {
            data.messages = [];
            defaultsApplied.push('messages');
        }
        if (data.unsupportedWorld === undefined) {
            data.unsupportedWorld = [];
            defaultsApplied.push('unsupportedWorld');
        }
        if (!Array.isArray(data.messages)) return { ok: false, reason: '存档消息记录结构非法' };
        if (!Array.isArray(data.unsupportedWorld) ||
            !data.unsupportedWorld.every((v) => typeof v === 'string'))
            return { ok: false, reason: '存档未支持记录结构非法' };
        changes.push('portSaveVersion 1 → 2');
        if (defaultsApplied.length > 0) changes.push(`补充缺失字段默认值 ${defaultsApplied.length} 项`);
        steps.push({ from: 1, to: 2, changes });
        data.portSaveVersion = 2;
    }

    const snap = data.snapshot as Record<string, unknown>;
    const meta = isPlainObject(data.meta) ? data.meta : {};
    const map = isPlainObject(data.map) ? data.map : {};
    const unknownKeys: SaveUnknownKeyLists = {
        topLevel: unknownKeysOf(data, KNOWN_TOP_LEVEL_KEYS),
        meta: unknownKeysOf(meta, KNOWN_META_KEYS),
        map: unknownKeysOf(map, KNOWN_MAP_KEYS),
        snapshot: unknownKeysOf(snap, KNOWN_SNAPSHOT_KEYS),
    };
    const report: SaveMigrationReport = {
        fromVersion: version,
        toVersion: CURRENT_PORT_SAVE_VERSION,
        migrated: version !== CURRENT_PORT_SAVE_VERSION,
        steps,
        defaultsApplied,
        unknownKeys,
    };
    const metaResult = normalizeMigrationMeta(data.migration, report);
    if (typeof metaResult === 'string') return { ok: false, reason: metaResult };
    if (version === 1 && steps.length > 0) {
        if (!metaResult.history.some((s) => s.from === 1 && s.to === 2)) metaResult.history.push(...steps);
        if (defaultsApplied.length > 0) metaResult.defaultsApplied = [...defaultsApplied];
    }
    metaResult.unknownKeys = unknownKeys;
    data.migration = metaResult;
    const preserved: PreservedSaveFields = {
        topLevel: pickKeys(data, unknownKeys.topLevel),
        meta: pickKeys(meta, unknownKeys.meta),
        map: pickKeys(map, unknownKeys.map),
        snapshot: pickKeys(snap, unknownKeys.snapshot),
    };
    return { ok: true, data, report, migration: metaResult, preserved };
}

export function pickKnownSnapshot(raw: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!isPlainObject(raw)) return out;
    for (const key of KNOWN_SNAPSHOT_KEYS) if (raw[key] !== undefined) out[key] = raw[key];
    return out;
}

export function pickKnownMap(raw: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!isPlainObject(raw)) return out;
    for (const key of KNOWN_MAP_KEYS) if (raw[key] !== undefined) out[key] = raw[key];
    return out;
}
