import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import {
    computeUnitFingerprint, verifyUnitBuildCache, writeJsonAtomic, manifestPathFor, UNIT_ENTRIES,
} from './build-cache.mjs';
import { unitBuildCacheState } from '../../test-fast/unit/ensure-build.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');

export function runCacheSelftest() {
    const root = mkdtempSync(join(tmpdir(), 'pixi-v2-cache-'));
    const outDir = join(root, 'out');
    const inputA = join(root, 'input-a.txt');
    const inputB = join(root, 'input-b.txt');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(inputA, 'A-content', 'utf8');
    writeFileSync(inputB, 'B-content', 'utf8');
    const options = (inputs) => ({ root, outDir, inputs, entries: ['x'], buildOptions: { format: 'esm', platform: 'node', target: 'node20', defineKeys: [] } });
    try {
        const cold = verifyUnitBuildCache(root, outDir, options([inputA]));
        assert.equal(cold.ok, false);
        assert.equal(cold.reason, 'manifest-missing');

        const fpA = computeUnitFingerprint(root, options([inputA]));
        const fpB = computeUnitFingerprint(root, options([inputB]));
        assert.notEqual(fpA.fingerprint, fpB.fingerprint);
        assert.equal(computeUnitFingerprint(root, options([inputA])).fingerprint, fpA.fingerprint, 'A -> B -> A restores fingerprint');
        assert.equal(computeUnitFingerprint(root, options([inputA])).fingerprint, fpA.fingerprint, 'B -> A equals standalone A');

        const artifact = join(outDir, 'x.mjs');
        writeFileSync(artifact, 'export const value = 1;\n', 'utf8');
        writeJsonAtomic(manifestPathFor(outDir), {
            schema: 'pixi-unit-build-v2', fingerprint: fpA.fingerprint,
            entries: ['x'], artifacts: { x: sha(readFileSync(artifact)) },
        });
        const hot = verifyUnitBuildCache(root, outDir, options([inputA]));
        assert.equal(hot.ok, true);
        assert.equal(hot.reason, 'hit');
        assert.equal(verifyUnitBuildCache(root, outDir, options([inputB])).reason, 'fingerprint-mismatch');

        writeFileSync(artifact, 'corrupt', 'utf8');
        assert.equal(verifyUnitBuildCache(root, outDir, options([inputA])).reason, 'artifact-corrupt:x');
        writeFileSync(artifact, '', 'utf8');
        assert.equal(verifyUnitBuildCache(root, outDir, options([inputA])).reason, 'artifact-empty:x');
        rmSync(artifact);
        assert.equal(verifyUnitBuildCache(root, outDir, options([inputA])).reason, 'artifact-missing:x');

        for (let i = 0; i < 8; i++) writeJsonAtomic(manifestPathFor(outDir), { schema: 'pixi-unit-build-v2', fingerprint: `f${i}`, entries: [], artifacts: {} });
        assert.ok(JSON.parse(readFileSync(manifestPathFor(outDir), 'utf8')).fingerprint === 'f7');
        assert.equal(readdirSync(outDir).filter((n) => n.includes('.tmp-')).length, 0, 'atomic writes leave no temp files');
        assert.equal(existsSync(join(root, 'test-fast/unit/.build.lock')), false);

        const real = unitBuildCacheState();
        assert.equal(real.ok, true, `real unit build cache must be valid: ${real.reason}`);
        assert.ok(UNIT_ENTRIES.length >= 14);
        return { ok: true, fingerprint: fpA.fingerprint, checks: ['cold-miss', 'hot-hit', 'A-B-A', 'B-A', 'fingerprint-mismatch', 'artifact-corrupt', 'artifact-empty', 'artifact-missing', 'atomic-write', 'real-cache-hit'] };
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
    console.log(JSON.stringify(runCacheSelftest(), null, 2));
}
