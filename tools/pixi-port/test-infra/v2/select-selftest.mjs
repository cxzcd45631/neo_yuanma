import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectAffected, collectChangedFiles, formatSelection } from './select-affected.mjs';

const has = (selection, pattern) => selection.files.some((f) => pattern.test(f));

export function runSelectSelftest() {
    const checks = [];
    const check = (name, fn) => {
        const result = fn();
        checks.push({ name, ok: true, detail: result ?? null });
        return result;
    };
    check('inventory.ts covers inventory/search/craft/shop/medical/weapon/death/save and skips migrated original', () => {
        const s = selectAffected({ files: ['src/inventory.ts'] });
        assert.equal(s.mode, 'L3');
        assert.equal(s.fallback, false);
        assert.ok(has(s, /inventory-invariants/));
        assert.ok(has(s, /stage76-crafting/));
        assert.ok(has(s, /stage77-shop/));
        assert.ok(has(s, /combat-s58-medical/));
        assert.ok(has(s, /combat-s75-weapon/));
        assert.ok(has(s, /combat-s61-death/));
        assert.ok(has(s, /combat-save/));
        assert.ok(has(s, /engine-ai-equipment/));
        assert.ok(has(s, /engine-save-inventory/));
        assert.equal(has(s, /combat-ai-equipment\.test\.mjs/), false, 'migrated original must be replaced by Node target');
        assert.ok(s.files.length <= 15);
        return { files: s.files.length };
    });
    check('loot.ts shares inventory domain', () => {
        const s = selectAffected({ files: ['src/loot.ts'] });
        assert.equal(s.mode, 'L3');
        assert.ok(has(s, /unit-loot-rng/));
        assert.ok(has(s, /inventory-invariants/));
        return { files: s.files.length };
    });
    check('creature-world/combat covers AI, contact, combat, death, move, sleep, encounter and save', () => {
        const s = selectAffected({ files: ['src/creature-world.ts'] });
        assert.equal(s.mode, 'L3');
        for (const re of [/engine-ai-targeting/, /combat-natural-contact/, /combat-player-death/, /combat-movement/, /combat-s59-sleep-wake/, /world-s72-ai-encounters/, /combat-save/, /engine-seed-sweep/]) {
            assert.ok(has(s, re), `missing ${re}`);
        }
        assert.equal(has(s, /creature-s68-ai-targeting\.test\.mjs/), false);
        assert.equal(has(s, /combat-r3-default-seed-sweep\.test\.mjs/), false);
        return { files: s.files.length };
    });
    check('save-migration covers migration, historical saves, restore, invalid input and rollback', () => {
        const s = selectAffected({ files: ['src/save-migration.ts'] });
        assert.equal(s.mode, 'L3');
        for (const re of [/unit-save-migration/, /save-persistence-audit/, /save-restore-exploration/, /save-restore-metadata/, /save-restore-r2-validation/, /save-restore-r3-validation/, /combat-save/, /stage84-save-migration/, /engine-save-inventory/]) {
            assert.ok(has(s, re), `missing ${re}`);
        }
        return { files: s.files.length };
    });
    check('world-screen/input covers real map, panels, buttons, drag, keyboard, touch and zoom with real render flag', () => {
        const s = selectAffected({ files: ['src/world-screen.ts'] });
        assert.equal(s.mode, 'L3');
        assert.equal(s.requireRealRender, true);
        for (const re of [/stage83-input-window/, /stage79-world-ui-parity/, /stage80-battle-ui-parity/, /stage81-panels-ui-parity/, /combat-ui/, /combat-debug-panel/, /inventory-invariants/, /browser-query/]) {
            assert.ok(has(s, re), `missing ${re}`);
        }
        return { files: s.files.length };
    });
    check('input.ts maps to same UI/input domain', () => {
        const s = selectAffected({ files: ['src/input.ts'] });
        assert.equal(s.mode, 'L3');
        assert.equal(s.requireRealRender, true);
        assert.ok(has(s, /stage83-input-window/));
        return { files: s.files.length };
    });
    check('world-session/game-state fall back to L4 planned daily coverage', () => {
        for (const file of ['src/world-session.ts', 'src/game-state.ts']) {
            const s = selectAffected({ files: [file] });
            assert.equal(s.mode, 'L4');
            assert.equal(s.fallback, true);
            assert.ok(s.layers.includes('L4'));
            assert.ok(has(s, /engine-seed-sweep/));
            assert.ok(has(s, /browser-query/));
            assert.equal(has(s, /combat-r3-default-seed-sweep\.test\.mjs/), false, 'L4 uses Node migrated replacement');
            assert.ok(s.replacedOriginals.length === 3);
        }
        return { mode: 'L4' };
    });
    check('shared helpers/test-infra expand to L4+L5 real render', () => {
        for (const file of ['test/helpers.mjs', 'test-infra/build-unit.mjs']) {
            const s = selectAffected({ files: [file] });
            assert.equal(s.mode, 'L4+L5');
            assert.ok(s.layers.includes('L4') && s.layers.includes('L5'));
            assert.equal(s.requireRealRender, true);
        }
        return { mode: 'L4+L5' };
    });
    check('pure documentation is doc-only and runs no game tests', () => {
        const s = selectAffected({ files: ['README.md', 'TEST-ARCHITECTURE-V2.md'] });
        assert.equal(s.docOnly, true);
        assert.equal(s.mode, 'doc-only');
        assert.equal(s.files.length, 0);
        assert.match(formatSelection(s), /未运行游戏测试/);
        return { mode: s.mode };
    });
    check('missing base and unknown XML/file fall back to L4 with warnings', () => {
        const missing = selectAffected({ base: 'refs/heads/does-not-exist-v2' });
        assert.equal(missing.mode, 'L4');
        assert.ok(missing.warnings.some((w) => w.includes('不可用')));
        const xml = selectAffected({ files: ['data/unknown-table.xml'] });
        assert.equal(xml.mode, 'L4');
        assert.ok(xml.warnings.some((w) => w.includes('XML')));
        const unknown = selectAffected({ files: ['mystery.bin'] });
        assert.equal(unknown.mode, 'L4');
        assert.ok(unknown.warnings.some((w) => w.includes('未知依赖')));
        return { warnings: missing.warnings.concat(xml.warnings, unknown.warnings).slice(0, 3) };
    });
    check('git working tree merges staged, unstaged, untracked, deleted and renamed files; empty diff is doc-only', () => {
        const root = mkdtempSync(join(tmpdir(), 'pixi-v2-select-'));
        try {
            const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
            git(['init', '-q']);
            mkdirSync(join(root, 'src'), { recursive: true });
            mkdirSync(join(root, 'docs'), { recursive: true });
            writeFileSync(join(root, 'src/old.ts'), 'old', 'utf8');
            writeFileSync(join(root, 'src/delete.ts'), 'delete', 'utf8');
            writeFileSync(join(root, 'docs/old.md'), 'doc', 'utf8');
            git(['add', '.']);
            git(['-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', 'commit', '-q', '-m', 'init']);
            const empty = collectChangedFiles({ root, base: 'HEAD' });
            assert.deepEqual(empty.files, []);
            const emptySelection = selectAffected({ root, base: 'HEAD' });
            assert.equal(emptySelection.docOnly, true);
            assert.equal(emptySelection.emptyDiff, true);
            git(['mv', 'src/old.ts', 'src/new.ts']);
            git(['mv', 'docs/old.md', 'docs/new.md']);
            git(['rm', '-q', 'src/delete.ts']);
            writeFileSync(join(root, 'src/added.ts'), 'added', 'utf8');
            writeFileSync(join(root, 'README.md'), 'doc', 'utf8');
            git(['add', 'src/added.ts', 'README.md']);
            writeFileSync(join(root, 'src/added.ts'), 'staged+unstaged', 'utf8');
            const changed = collectChangedFiles({ root, base: 'HEAD' });
            for (const f of ['src/new.ts', 'src/old.ts', 'src/delete.ts', 'src/added.ts', 'docs/new.md', 'docs/old.md', 'README.md']) {
                assert.ok(changed.files.includes(f), `missing changed file ${f}`);
            }
            const selection = selectAffected({ root, base: 'HEAD' });
            assert.equal(selection.fallback, true);
            assert.equal(selection.mode, 'L4');
            return { changed: changed.files };
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
    return { ok: true, checks };
}

if (process.argv[1] && process.argv[1].endsWith('select-selftest.mjs')) {
    console.log(JSON.stringify(runSelectSelftest(), null, 2));
}
