import type { GameData, EncounterRow } from './game-data';
import type { MapCreature } from './creature-world';
import { isStatModifierField } from './world-core';

const AI_SUPPORTED_EFFECTS = new Set(['SetImmunity', 'ChainCondition', 'ArmorWound', 'SetWaypoint']);
const AI_SUPPORTED_FIELDS = new Set([
    'fSleepDebt', 'fFoodDebt', 'fWaterDebt', 'fCoreTemp',
    'm_fBloodLeft', 'm_fImmuneLeft', 'm_fPainLeft', 'm_fMovesLeft',
    'Asleep', 'KnockDown', 'Crippled', 'm_fMorale', 'Threat', 'AddRecipe',
    'TriggerEncounter', 'EmptyGroundSlot',
]);

const exclusiveCache = new WeakMap<GameData, Set<number>>();

// Encounter IDs directly listed by creature templates plus their normal
// response-target closure. These are the AI-exclusive encounters that can be
// selected by DM.EncounterCheck when the player shares a hex with a creature.
export function getAIExclusiveEncounterIds(data: GameData): Set<number> {
    const cached = exclusiveCache.get(data);
    if (cached) return cached;
    const roots = new Set<number>();
    for (const template of data.creatures.templates.values()) {
        for (const id of template.encounterIds) if (Number.isInteger(id) && id > 0) roots.add(id);
    }
    const closure = new Set<number>();
    const queue = [...roots];
    while (queue.length > 0) {
        const id = queue.shift()!;
        if (closure.has(id)) continue;
        closure.add(id);
        const enc = data.encounters.get(id);
        if (!enc) continue;
        for (const rule of enc.responses) {
            if (rule.output !== 0 && rule.output !== 1 && !closure.has(rule.output)) queue.push(rule.output);
        }
    }
    exclusiveCache.set(data, closure);
    return closure;
}

export function isAIExclusiveEncounter(data: GameData, id: number): boolean {
    return getAIExclusiveEncounterIds(data).has(id);
}

export function aiEncounterPreconditionsOk(data: GameData, c: MapCreature, enc: EncounterRow | undefined): boolean {
    if (!enc) return false;
    // Encounter.PreconditionsOK: price is player-only (AI is not Player).
    if (enc.price > 0) return false;
    for (const cond of enc.preconditions) {
        const present = c.conditions.includes(Math.abs(cond));
        if (cond > 0 && !present) return false;
        if (cond < 0 && present) return false;
    }
    return true;
}

export function aiConditionFullySupported(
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
            if (!AI_SUPPORTED_EFFECTS.has(eff.method)) {
                return { ok: false, detail: `条件 ${cid}(${def.name}) 的效果 ${eff.method} 未实现` };
            }
            if (eff.method === 'ChainCondition') {
                for (const p of eff.params) {
                    const pc = Number(p);
                    if (Number.isFinite(pc) && pc !== 0 && !visited.has(Math.abs(pc))) queue.push(Math.abs(pc));
                }
            }
        }
        for (const f of def.fieldNames) {
            if (!f || isStatModifierField(f) || AI_SUPPORTED_FIELDS.has(f)) continue;
            return { ok: false, detail: `条件 ${cid}(${def.name}) 的字段 ${f} 未实现` };
        }
        if (includeNext) {
            for (const n of def.idNext) if (n !== 0 && !visited.has(Math.abs(n))) queue.push(Math.abs(n));
            for (const th of def.thresholds) for (const c of th.conditions) {
                if (c !== 0 && !visited.has(Math.abs(c))) queue.push(Math.abs(c));
            }
        }
    }
    return { ok: true };
}

// AICreature.HandleEncounter subset: normal (type 0) encounters whose
// conditions/effects and free response targets can be settled without battle,
// teleport, creature spawning or other unsupported branches.
export function aiTriggeredEncounterIssue(
    data: GameData,
    id: number,
    seen = new Set<number>(),
): string | null {
    if (seen.has(id)) return null;
    seen.add(id);
    const enc = data.encounters.get(id);
    if (!enc) return `遭遇 #${id} 不存在`;
    if (enc.type !== 0) return `遭遇 #${id} 类型 ${enc.type} 非普通事件，AI HandleEncounter 尚未支持`;
    if (enc.teleport.x !== 0 || enc.teleport.y !== 0) return `遭遇 #${id} 传送尚未支持`;
    if (enc.teleportRange > 0) return `遭遇 #${id} 范围传送尚未支持`;
    if (enc.creatureId > 0) return `遭遇 #${id} 生成生物尚未支持`;
    if (enc.removeCreatures) return `遭遇 #${id} 移除生物尚未支持`;
    if (enc.price !== 0) return `遭遇 #${id} 价格 ${enc.price} 非 0`;
    for (const value of enc.conditionsRaw) {
        if (value > 1 || value < -1) {
            const cid = Math.abs(value);
            if (!data.conditions.has(cid)) return `遭遇 #${id} 条件 ${cid} 未定义`;
            const support = aiConditionFullySupported(data, cid, { includeNext: true });
            if (!support.ok) return `遭遇 #${id} 条件 ${cid} 未支持: ${support.detail ?? ''}`;
        }
    }
    if (enc.responses.length === 0) return `遭遇 #${id} 没有响应规则`;
    for (const rule of enc.responses) {
        if (rule.output === 0) continue;
        if (rule.output === 1) continue;
        if (!data.encounters.has(rule.output)) return `遭遇 #${id} 响应目标 #${rule.output} 不存在`;
        const free = rule.requirements.every((req) => req.id === '');
        if (!free) continue;
        const targetIssue = aiTriggeredEncounterIssue(data, rule.output, seen);
        if (targetIssue) return `遭遇 #${id} 响应目标 #${rule.output} 未支持: ${targetIssue}`;
    }
    return null;
}
