import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const outDir = resolve(root, 'test-fast/unit/.build');
const lockDir = resolve(root, 'test-fast/unit/.build.lock');
const entries = ['battle-runtime', 'combat-check', 'combat-transaction', 'creature-equipment', 'game-data', 'starting-equipment', 'loot', 'rng', 'inventory', 'save-migration'];

function newestSourceMtime() {
    const srcDir = resolve(root, 'src');
    let newest = 0;
    for (const name of readdirSync(srcDir)) {
        if (!name.endsWith('.ts')) continue;
        newest = Math.max(newest, statSync(resolve(srcDir, name)).mtimeMs);
    }
    return newest;
}

function buildFresh() {
    if (!entries.every((name) => existsSync(resolve(outDir, `${name}.mjs`)))) return false;
    const builtAt = Math.min(...entries.map((name) => statSync(resolve(outDir, `${name}.mjs`)).mtimeMs));
    return builtAt >= newestSourceMtime();
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function ensureUnitBuild() {
    if (buildFresh()) return;
    const deadline = Date.now() + 60_000;
    let locked = false;
    while (!locked) {
        try {
            mkdirSync(lockDir);
            locked = true;
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            if (existsSync(lockDir)) {
                try {
                    if (Date.now() - statSync(lockDir).mtimeMs > 60_000) {
                        rmSync(lockDir, { recursive: true, force: true });
                        continue;
                    }
                } catch { /* lock removed concurrently */ }
            }
            if (buildFresh()) return;
            if (Date.now() > deadline) throw Error('timed out waiting for unit build lock');
            sleep(50);
        }
    }
    try {
        if (!buildFresh()) {
            execFileSync(process.execPath, [resolve(root, 'test-infra/build-unit.mjs')], {
                cwd: root,
                stdio: 'inherit',
            });
        }
    } finally {
        rmSync(lockDir, { recursive: true, force: true });
    }
    if (!buildFresh()) throw Error('unit build artifacts are missing or stale');
}
