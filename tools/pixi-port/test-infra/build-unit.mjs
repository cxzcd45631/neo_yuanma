import { build } from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import {
    BUILD_OPTIONS, UNIT_ENTRIES, computeUnitFingerprint, manifestPathFor, writeJsonAtomic,
} from './v2/build-cache.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const entries = {
    'game-data': 'src/game-data.ts',
    'combat-check': 'src/combat-check.ts',
    'creature-equipment': 'src/creature-equipment.ts',
    'battle-runtime': 'src/battle-runtime.ts',
    'combat-transaction': 'src/combat-transaction.ts',
    'starting-equipment': 'src/starting-equipment.ts',
    'loot': 'src/loot.ts',
    'rng': 'src/rng.ts',
    'inventory': 'src/inventory.ts',
    'save-migration': 'src/save-migration.ts',
    'world-core': 'src/world-core.ts',
    'world-session': 'src/world-session.ts',
    'game-state': 'src/game-state.ts',
    'probes': 'src/probes.ts',
};
for (const name of UNIT_ENTRIES) if (!entries[name]) throw Error(`Missing entry ${name}`);
const generated = (name) => readFileSync(resolve(root, 'generated', name), 'utf8');
const outDir = resolve(root, 'test-fast/unit/.build');
const tmpDir = resolve(root, `test-fast/unit/.build-tmp-${process.pid}`);
mkdirSync(tmpDir, { recursive: true });
try {
    await build({
        absWorkingDir: root,
        entryPoints: entries,
        outdir: tmpDir,
        bundle: true,
        format: BUILD_OPTIONS.format,
        platform: BUILD_OPTIONS.platform,
        target: BUILD_OPTIONS.target,
        outExtension: { '.js': '.mjs' },
        sourcemap: false,
        logLevel: 'warning',
        define: {
            __GUI_VALUES__: generated('gui-values.json'),
            __CONSTANTS__: generated('constants.json'),
            __IMAGE_SIZES__: generated('image-sizes.json'),
            __RESOURCES__: generated('resources.json'),
        },
    });
    mkdirSync(outDir, { recursive: true });
    const artifacts = {};
    const built = readdirSync(tmpDir).filter((n) => n.endsWith('.mjs')).sort();
    for (const name of built) {
        const from = resolve(tmpDir, name);
        const to = resolve(outDir, name);
        renameSync(from, to);
        artifacts[name.slice(0, -4)] = createHash('sha256').update(readFileSync(to)).digest('hex');
    }
    const computed = computeUnitFingerprint(root, { entries: UNIT_ENTRIES });
    writeJsonAtomic(manifestPathFor(outDir), {
        schema: 'pixi-unit-build-v2',
        fingerprint: computed.fingerprint,
        entries: UNIT_ENTRIES,
        buildOptions: computed.buildOptions,
        tool: computed.tool,
        inputs: computed.inputs,
        artifacts,
        builtAt: new Date().toISOString(),
    });
} finally {
    rmSync(tmpDir, { recursive: true, force: true });
}
