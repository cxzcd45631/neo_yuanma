import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const v2Root = fileURLToPath(new URL('.', import.meta.url));
export const projectRoot = resolve(v2Root, '..', '..');
export const manifestPath = resolve(v2Root, 'baseline-manifest.json');
export const mapPath = resolve(v2Root, 'equivalence-map.json');

export function loadManifest(path = manifestPath) {
    return JSON.parse(readFileSync(path, 'utf8'));
}
export function loadMap(path = mapPath) {
    return JSON.parse(readFileSync(path, 'utf8'));
}

export function targetsOf(mapping) {
    const base = mapping.v2File ? [{ id: mapping.v2Id, file: mapping.v2File, name: mapping.v2Name, assertions: mapping.assertions }] : [];
    return [...base, ...(mapping.additionalTargets ?? [])];
}

export function validateCoverage(manifest, map, options = {}) {
    const root = options.projectRoot ?? projectRoot;
    const errors = [];
    const baseline = manifest.tests ?? [];
    const mappings = map.mappings ?? [];
    const byId = new Map();
    for (const t of baseline) {
        if (!t.id) errors.push('baseline test missing id');
        else if (byId.has(t.id)) errors.push(`duplicate baseline id ${t.id}`);
        else byId.set(t.id, t);
    }
    if (manifest.baselineCount != null && manifest.baselineCount !== baseline.length)
        errors.push(`manifest baselineCount ${manifest.baselineCount} != tests ${baseline.length}`);
    if (map.baselineCount != null && map.baselineCount !== baseline.length)
        errors.push(`map baselineCount ${map.baselineCount} != tests ${baseline.length}`);
    const seen = new Map();
    const seenV2 = new Map();
    for (const m of mappings) {
        if (!m.baselineId) { errors.push('mapping missing baselineId'); continue; }
        if (!byId.has(m.baselineId)) errors.push(`orphan mapping ${m.baselineId}`);
        seen.set(m.baselineId, (seen.get(m.baselineId) ?? 0) + 1);
        const targets = targetsOf(m);
        if (targets.length === 0) errors.push(`mapping ${m.baselineId} has no V2 target`);
        for (const target of targets) {
            if (!target.id) errors.push(`mapping ${m.baselineId} target missing id`);
            else if (seenV2.has(target.id)) errors.push(`duplicate V2 target id ${target.id}`);
            else seenV2.set(target.id, m.baselineId);
            if (!target.file) errors.push(`mapping ${m.baselineId} target missing file`);
            else if (!existsSync(resolve(root, target.file))) errors.push(`missing target file ${target.file}`);
            if (!target.assertions) errors.push(`mapping ${m.baselineId} target missing assertion responsibility`);
        }
        if (!['retained', 'split', 'merged', 'migrated', 'replaced'].includes(m.status))
            errors.push(`mapping ${m.baselineId} invalid status ${m.status}`);
        if (m.mode && !['node', 'browser'].includes(m.mode))
            errors.push(`mapping ${m.baselineId} invalid mode ${m.mode}`);
    }
    for (const id of byId.keys()) {
        const count = seen.get(id) ?? 0;
        if (count === 0) errors.push(`missing mapping for baseline ${id}`);
        else if (count > 1) errors.push(`duplicate mapping for baseline ${id} (${count})`);
    }
    if (mappings.length !== baseline.length)
        errors.push(`mapping count ${mappings.length} != baseline count ${baseline.length}`);
    const additions = map.additions ?? [];
    const seenAdd = new Set();
    for (const add of additions) {
        if (!add.id) errors.push('addition missing id');
        else if (seenAdd.has(add.id)) errors.push(`duplicate addition id ${add.id}`);
        else seenAdd.add(add.id);
        if (!add.file) errors.push(`addition ${add.id} missing file`);
        else if (!existsSync(resolve(root, add.file))) errors.push(`missing addition file ${add.file}`);
        if (!add.name) errors.push(`addition ${add.id} missing name`);
        if (!add.domain) errors.push(`addition ${add.id} missing domain`);
        if (!add.environment) errors.push(`addition ${add.id} missing environment`);
        if (!Array.isArray(add.subscenarios)) errors.push(`addition ${add.id} missing subscenarios`);
    }
    return {
        ok: errors.length === 0,
        baselineCount: baseline.length,
        mappingCount: mappings.length,
        v2TargetCount: seenV2.size,
        additionCount: additions.length,
        errors,
    };
}

export function simulateManifestMutation(manifest, map, kind) {
    const nextMap = structuredClone(map);
    if (kind === 'missing') nextMap.mappings = nextMap.mappings.slice(0, -1);
    else if (kind === 'duplicate') nextMap.mappings.push(structuredClone(nextMap.mappings[0]));
    else if (kind === 'swap') {
        // Drop one mapping and duplicate another so the total count stays the same.
        const dropped = nextMap.mappings.pop();
        nextMap.mappings.push(structuredClone(nextMap.mappings[0]));
        void dropped;
    }
    return { manifest, map: nextMap };
}
