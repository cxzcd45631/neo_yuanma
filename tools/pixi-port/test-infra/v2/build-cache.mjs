import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

export const UNIT_ENTRIES = [
    'game-data', 'combat-check', 'creature-equipment', 'battle-runtime',
    'combat-transaction', 'starting-equipment', 'loot', 'rng', 'inventory',
    'save-migration', 'world-core', 'world-session', 'game-state', 'probes',
];

export const BUILD_OPTIONS = {
    format: 'esm', platform: 'node', target: 'node20',
    defineKeys: ['__GUI_VALUES__', '__CONSTANTS__', '__IMAGE_SIZES__', '__RESOURCES__'],
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function listFiles(dir, predicate) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter(predicate).sort().map((name) => resolve(dir, name));
}

export function collectUnitInputs(root) {
    const files = [
        ...listFiles(resolve(root, 'src'), (n) => n.endsWith('.ts')),
        ...listFiles(resolve(root, 'generated'), (n) => n.endsWith('.json')),
        ...listFiles(resolve(root, '../../data'), (n) => n.endsWith('.xml')),
        ...listFiles(resolve(root, 'scripts'), (n) => n === 'gen.mjs'),
        ...[
            'test-infra/build-unit.mjs',
            'test-fast/unit/ensure-build.mjs',
            'test-fast/unit/xml-rows.mjs',
        ].map((p) => resolve(root, p)).filter((p) => existsSync(p)),
    ];
    return [...new Set(files)].sort();
}

function esbuildVersion(root) {
    try {
        const pkg = JSON.parse(readFileSync(resolve(root, 'node_modules/esbuild/package.json'), 'utf8'));
        return pkg.version ?? 'unknown';
    } catch {
        return 'unknown';
    }
}

export function computeUnitFingerprint(root, options = {}) {
    const entries = options.entries ?? UNIT_ENTRIES;
    const buildOptions = { ...BUILD_OPTIONS, ...(options.buildOptions ?? {}) };
    const files = options.inputs ?? collectUnitInputs(root);
    const inputs = files.map((file) => {
        const data = readFileSync(file);
        return { path: relative(root, file).replace(/\\/g, '/'), sha256: sha256(data), size: data.length };
    });
    const tool = {
        node: process.version, platform: process.platform, arch: process.arch,
        esbuild: esbuildVersion(root),
    };
    const payload = JSON.stringify({ schema: 'pixi-unit-build-v2', entries, buildOptions, tool, inputs });
    return { fingerprint: sha256(payload), entries, buildOptions, tool, inputs };
}

export function manifestPathFor(outDir) {
    return resolve(outDir, 'cache-manifest.json');
}

export function writeJsonAtomic(path, value) {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    try {
        renameSync(tmp, path);
    } catch (error) {
        try { rmSync(path, { force: true }); renameSync(tmp, path); } catch { throw error; }
    }
}

export function readBuildManifest(outDir) {
    const path = manifestPathFor(outDir);
    if (!existsSync(path)) return null;
    try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

export function verifyUnitBuildCache(root, outDir, options = {}) {
    const computed = computeUnitFingerprint(root, options);
    const manifest = readBuildManifest(outDir);
    if (!manifest) return { ok: false, reason: 'manifest-missing', fingerprint: computed.fingerprint };
    if (manifest.schema !== 'pixi-unit-build-v2') return { ok: false, reason: 'manifest-schema', fingerprint: computed.fingerprint };
    if (manifest.fingerprint !== computed.fingerprint)
        return { ok: false, reason: 'fingerprint-mismatch', fingerprint: computed.fingerprint, cached: manifest.fingerprint };
    const entries = computed.entries;
    for (const name of entries) {
        const file = resolve(outDir, `${name}.mjs`);
        if (!existsSync(file)) return { ok: false, reason: `artifact-missing:${name}`, fingerprint: computed.fingerprint };
        const stat = statSync(file);
        if (!stat.size) return { ok: false, reason: `artifact-empty:${name}`, fingerprint: computed.fingerprint };
        const hash = sha256(readFileSync(file));
        if (manifest.artifacts?.[name] !== hash)
            return { ok: false, reason: `artifact-corrupt:${name}`, fingerprint: computed.fingerprint };
    }
    return { ok: true, reason: 'hit', fingerprint: computed.fingerprint, manifest };
}
