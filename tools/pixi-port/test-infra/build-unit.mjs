import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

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
};
await build({
    absWorkingDir: root,
    entryPoints: entries,
    outdir: 'test-fast/unit/.build',
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outExtension: { '.js': '.mjs' },
    sourcemap: false,
    logLevel: 'warning',
});
