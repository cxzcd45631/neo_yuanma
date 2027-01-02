import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { UNIT_ENTRIES, verifyUnitBuildCache } from '../../test-infra/v2/build-cache.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const outDir = resolve(root, 'test-fast/unit/.build');
const lockDir = resolve(root, 'test-fast/unit/.build.lock');

function cacheState() {
    return verifyUnitBuildCache(root, outDir, { entries: UNIT_ENTRIES });
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function ensureUnitBuild() {
    if (cacheState().ok) return;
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
            if (cacheState().ok) return;
            if (Date.now() > deadline) throw Error('timed out waiting for unit build lock');
            sleep(50);
        }
    }
    try {
        if (!cacheState().ok) {
            execFileSync(process.execPath, [resolve(root, 'test-infra/build-unit.mjs')], {
                cwd: root,
                stdio: 'inherit',
            });
        }
    } finally {
        rmSync(lockDir, { recursive: true, force: true });
    }
    const finalState = cacheState();
    if (!finalState.ok) throw Error(`unit build cache invalid after build: ${finalState.reason}`);
}

export function unitBuildCacheState() {
    return cacheState();
}
