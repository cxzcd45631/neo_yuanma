import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadManifest, loadMap, projectRoot } from './manifest.mjs';

const argsToObject = (argv) => {
    const out = {};
    for (const arg of argv) {
        if (arg.startsWith('--')) {
            const m = arg.match(/^--([^=]+)=(.*)$/);
            if (m) out[m[1]] = m[2];
            else out[arg.slice(2)] = true;
        }
    }
    return out;
};

const categories = JSON.parse(readFileSync(resolve(projectRoot, 'test-infra/categories.json'), 'utf8'));
const allBaselineFiles = () => readdirSync(resolve(projectRoot, 'test')).filter((n) => n.endsWith('.test.mjs')).sort().map((n) => `test/${n}`);
const allV2Files = () => {
    const dir = resolve(projectRoot, 'test/v2');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort().map((n) => `test/v2/${n}`);
};

function git(args, root) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function collectChangedFiles(options = {}) {
    const root = options.root ?? projectRoot;
    if (options.files?.length) return { files: [...new Set(options.files)], source: 'explicit-files', warnings: [] };
    const warnings = [];
    const base = options.base;
    if (base) {
        try {
            git(['rev-parse', '--verify', `${base}^{commit}`], root);
        } catch (error) {
            return { files: [], source: 'missing-git-history', warnings: [`基准 ${base} 不可用，回退到 L4`], fallback: true };
        }
    }
    const files = new Set();
    const diffArgs = ['diff', '--name-status', '-M'];
    if (base) diffArgs.push(base);
    try {
        const out = git(diffArgs, root);
        for (const line of out.split(/\r?\n/).filter(Boolean)) {
            const parts = line.split('\t');
            const status = parts[0];
            if (status.startsWith('R') || status.startsWith('C')) {
                if (parts[1]) files.add(parts[1]);
                if (parts[2]) files.add(parts[2]);
            } else if (parts[1]) files.add(parts[1]);
        }
    } catch (error) {
        return { files: [], source: 'git-error', warnings: [`git diff 失败: ${String(error.message ?? error).slice(0, 160)}，回退到 L4`], fallback: true };
    }
    if (!base) {
        try {
            for (const line of git(['diff', '--cached', '--name-status', '-M'], root).split(/\r?\n/).filter(Boolean)) {
                const parts = line.split('\t');
                if (parts[0].startsWith('R') || parts[0].startsWith('C')) {
                    if (parts[1]) files.add(parts[1]);
                    if (parts[2]) files.add(parts[2]);
                } else if (parts[1]) files.add(parts[1]);
            }
        } catch { /* staged diff optional */ }
    }
    try {
        for (const line of git(['ls-files', '--others', '--exclude-standard'], root).split(/\r?\n/).filter(Boolean)) {
            files.add(line);
        }
    } catch { /* untracked optional */ }
    return { files: [...files].sort(), source: base ? `git-diff:${base}` : 'git-working-tree', warnings };
}

function normalizeChanged(file) {
    const p = file.replace(/\\/g, '/');
    const idx = p.indexOf('tools/pixi-port/');
    if (idx >= 0) return p.slice(idx + 'tools/pixi-port/'.length);
    return p.replace(/^\.\//, '');
}

function selectByCategories(names) {
    const set = new Set();
    for (const name of names) for (const f of categories[name] ?? []) set.add(f);
    return set;
}

function selectByKeywords(keywords) {
    const re = new RegExp(keywords.join('|'), 'i');
    return [...allBaselineFiles(), ...allV2Files()].filter((f) => re.test(basename(f)));
}

function scenarioInfo(file, manifest, map) {
    const baseTests = manifest.tests.filter((t) => t.file === file);
    const nodeMappings = map.mappings.filter((m) => m.v2File === file && m.mode === 'node');
    const additions = (map.additions ?? []).filter((a) => a.file === file);
    const ids = [
        ...baseTests.map((t) => t.id),
        ...nodeMappings.map((m) => m.v2Id),
        ...additions.map((a) => a.id),
    ];
    return {
        file,
        tests: Math.max(baseTests.length, nodeMappings.length, additions.length),
        ids: [...new Set(ids)],
    };
}

export function selectAffected(options = {}) {
    const root = options.root ?? projectRoot;
    const manifest = loadManifest();
    const map = loadMap();
    const changedRaw = collectChangedFiles({ ...options, root });
    const warnings = [...changedRaw.warnings];
    if (changedRaw.fallback) {
        return {
            mode: 'L4', layers: ['L4'], fallback: true, docOnly: false, warnings,
            changed: [], files: [...allBaselineFiles(), ...allV2Files()], scenarios: [], reasons: [],
            source: changedRaw.source, legacy: false, replacedOriginals: [],
        };
    }
    const changed = changedRaw.files.map(normalizeChanged).filter(Boolean);
    if (changed.length === 0) {
        return {
            mode: 'none', layers: [], fallback: false, docOnly: true, emptyDiff: true, warnings: ['空差异：没有改动文件，未运行游戏测试'],
            changed: [], files: [], scenarios: [], reasons: [], source: changedRaw.source, legacy: false, replacedOriginals: [],
        };
    }
    const selected = new Map();
    const reasons = [];
    let requireRealRender = false;
    let docOnly = changed.every((f) => /\.(md|markdown|txt|rst)$/i.test(f) || f.startsWith('docs/'));
    if (docOnly) {
        return {
            mode: 'doc-only', layers: [], fallback: false, docOnly: true, warnings: [],
            changed, files: [], scenarios: [], reasons: [{ file: changed.join(', '), reason: '纯文档修改', mode: 'doc-only' }],
            source: changedRaw.source, legacy: false, replacedOriginals: [],
        };
    }
    const add = (file, reason) => {
        if (!existsSync(resolve(root, file))) return;
        if (!selected.has(file)) selected.set(file, []);
        if (!selected.get(file).includes(reason)) selected.get(file).push(reason);
    };
    let fallbackL4 = false;
    for (const file of changed) {
        const base = basename(file);
        if (/\.(md|markdown|txt|rst)$/i.test(file) || file.startsWith('docs/')) {
            reasons.push({ file, reason: '纯文档修改（未运行游戏测试）', mode: 'doc-only' });
            continue;
        }
        if (file === 'src/inventory.ts' || file === 'src/loot.ts') {
            const files = [
                'test/inventory-invariants.test.mjs', 'test/stage74-inventory-stacking-containers.test.mjs',
                'test/stage76-crafting-recipes-tools.test.mjs', 'test/stage77-shop-pricing-restock.test.mjs',
                'test/combat-s58-medical-panel.test.mjs', 'test/combat-s75-weapon-modes-ammo.test.mjs',
                'test/combat-s61-death-causes.test.mjs', 'test/combat-save.test.mjs',
                'test/unit-loot-rng.test.mjs', 'test/v2/engine-ai-equipment.test.mjs',
                'test/v2/engine-save-inventory.test.mjs', 'test/v2/engine-browser-parity.test.mjs',
            ];
            for (const f of files) add(f, `库存/搜寻/制作/商店/医疗/武器/死亡掉落/存档代表场景 (${file})`);
            reasons.push({ file, reason: '库存与掉落领域：库存、搜寻、制作、商店、医疗、武器、死亡掉落和存档', mode: 'L3', scenarios: files.length });
        } else if (/^src\/(creature-world|creature-|combat-|battle-|wound|rng-production|ai-)/.test(file)) {
            const files = [
                'test/v2/engine-ai-targeting.test.mjs', 'test/v2/engine-ai-equipment.test.mjs',
                'test/v2/engine-seed-sweep.test.mjs', 'test/v2/engine-browser-parity.test.mjs',
                'test/combat-natural-contact.test.mjs', 'test/combat-r2-contact.test.mjs',
                'test/combat-player-death.test.mjs', 'test/combat-movement.test.mjs',
                'test/world-s72-ai-encounters.test.mjs', 'test/combat-s59-sleep-wake.test.mjs',
                'test/combat-save.test.mjs', 'test/save-persistence-audit.test.mjs',
            ];
            for (const f of files) add(f, `AI/接触/战斗/死亡/移动/睡眠/遭遇/存档代表场景 (${file})`);
            reasons.push({ file, reason: 'AI 与战斗领域：AI、接触、战斗、死亡、移动、睡眠、遭遇及存档', mode: 'L3', scenarios: files.length });
        } else if (file === 'src/save-migration.ts') {
            const files = [
                'test/unit-save-migration.test.mjs', 'test/save-persistence-audit.test.mjs',
                'test/save-restore-exploration.test.mjs', 'test/save-restore-metadata.test.mjs',
                'test/save-restore-r2-validation.test.mjs', 'test/save-restore-r3-validation.test.mjs',
                'test/combat-save.test.mjs', 'test/stage84-save-migration.test.mjs',
                'test/v2/engine-save-inventory.test.mjs',
            ];
            for (const f of files) add(f, `存档迁移/历史档/保存/刷新恢复/非法输入/回滚代表场景 (${file})`);
            reasons.push({ file, reason: '存档迁移领域：迁移、历史档、保存、刷新恢复、非法输入及回滚', mode: 'L3', scenarios: files.length });
        } else if (file === 'src/world-screen.ts' || file === 'src/input.ts' || /^src\/.*screen\.ts$/.test(file)) {
            const files = [
                'test/stage83-input-window.test.mjs', 'test/stage79-world-ui-parity.test.mjs',
                'test/stage80-battle-ui-parity.test.mjs', 'test/stage81-panels-ui-parity.test.mjs',
                'test/combat-ui.test.mjs', 'test/combat-debug-panel.test.mjs',
                'test/inventory-invariants.test.mjs', 'test/v2/browser-query.test.mjs',
            ];
            for (const f of files) add(f, `真实地图/面板/按钮/拖拽/键盘/触摸/缩放代表场景 (${file})`);
            requireRealRender = true;
            reasons.push({ file, reason: '界面与输入领域：真实地图、面板、按钮、拖拽、键盘、触摸与缩放', mode: 'L3', requireRealRender: true, scenarios: files.length });
        } else if (file === 'src/world-session.ts' || file === 'src/game-state.ts') {
            fallbackL4 = true;
            reasons.push({ file, reason: '核心引擎/共享状态改动，默认扩大到 L4', mode: 'L4' });
        } else if (/^(test\/helpers\.mjs|test\/r3-helpers\.mjs|test\/victory-helpers\.mjs|test-infra\/|test-fast\/|package\.json|scripts\/|build\.mjs|tsconfig|server\.mjs|generated\/)/.test(file)) {
            fallbackL4 = true;
            requireRealRender = /helpers|world-screen|input|test-infra|test-fast/.test(file);
            reasons.push({ file, reason: `共享构建/测试助手/测试语义改动，扩大到 L4${requireRealRender ? ' 并增加真实渲染验证' : ''}`, mode: requireRealRender ? 'L4+L5' : 'L4' });
        } else if (/\.xml$/i.test(file) || file.startsWith('data/')) {
            fallbackL4 = true;
            warnings.push(`XML/数据输入 ${file} 依赖未知，按规则回退到 L4`);
            reasons.push({ file, reason: '未知 XML/数据依赖，回退 L4', mode: 'L4' });
        } else if (/^src\//.test(file)) {
            const files = new Set([...selectByCategories(['unit', 'world']), ...selectByKeywords([base.replace(/\.ts$/, ''), 'world', 'save', 'inventory'])]);
            for (const f of files) add(f, `源码领域映射 (${file})`);
            reasons.push({ file, reason: '源码领域映射到单元/世界/存档相关场景', mode: 'L3' });
        } else {
            fallbackL4 = true;
            warnings.push(`未知依赖 ${file}，回退到 L4`);
            reasons.push({ file, reason: '未知依赖，回退 L4', mode: 'L4' });
        }
    }
    const allBase = allBaselineFiles();
    const allV2 = allV2Files();
    const baselineFileById = new Map(manifest.tests.map((t) => [t.id, t.file]));
    const migratedOriginalToNode = new Map();
    for (const file of allBase) {
        const maps = map.mappings.filter((m) => baselineFileById.get(m.baselineId) === file);
        if (maps.length === 0) continue;
        if (maps.every((m) => m.status === 'migrated' && m.v2File)) {
            migratedOriginalToNode.set(file, [...new Set(maps.map((m) => m.v2File))]);
        }
    }
    let files;
    let replacedOriginals = [];
    if (fallbackL4) {
        files = [...allBase.filter((f) => !migratedOriginalToNode.has(f)), ...allV2].sort();
        replacedOriginals = [...migratedOriginalToNode.keys()].sort();
    } else {
        const planned = new Set(selected.keys());
        for (const [original, nodes] of migratedOriginalToNode) {
            if (!planned.has(original)) continue;
            planned.delete(original);
            replacedOriginals.push(original);
            for (const node of nodes) {
                planned.add(node);
                const reason = `已迁移到 Node 等价测试（原浏览器保留 L5）: ${original}`;
                if (!selected.has(node)) selected.set(node, []);
                if (!selected.get(node).includes(reason)) selected.get(node).push(reason);
            }
        }
        files = [...planned].sort();
    }
    if (files.length === 0) {
        warnings.push('程序改动却选中零项，回退到 L4');
        fallbackL4 = true;
        files = [...allBase.filter((f) => !migratedOriginalToNode.has(f)), ...allV2].sort();
        replacedOriginals = [...migratedOriginalToNode.keys()].sort();
    }
    const layers = fallbackL4 ? (requireRealRender ? ['L4', 'L5'] : ['L4']) : ['L3'];
    const mode = fallbackL4 ? (requireRealRender ? 'L4+L5' : 'L4') : 'L3';
    const scenarios = files.map((f) => ({ ...scenarioInfo(f, manifest, map), reasons: selected.get(f) ?? ['回退覆盖'] }));
    return {
        mode, layers, fallback: fallbackL4, docOnly: false, warnings,
        changed, files, scenarios, reasons, source: changedRaw.source,
        legacy: false, requireRealRender, replacedOriginals,
    };
}

export function formatSelection(selection) {
    const lines = [];
    lines.push(`Affected selection: mode=${selection.mode} source=${selection.source} files=${selection.files.length} fallback=${selection.fallback} docOnly=${selection.docOnly}`);
    if (selection.warnings.length) for (const w of selection.warnings) lines.push(`WARNING: ${w}`);
    lines.push('改动文件 -> 选择原因 -> 场景 ID -> 运行模式');
    for (const r of selection.reasons) lines.push(`  ${r.file} -> ${r.reason} -> ${r.mode}`);
    if (selection.scenarios.length) {
        lines.push('Scenarios:');
        for (const s of selection.scenarios) {
            const ids = s.ids.length ? `${s.ids.slice(0, 6).join(',')}${s.ids.length > 6 ? `,...(+${s.ids.length - 6})` : ''}` : 'V2-new';
            lines.push(`  ${s.file} -> ${s.reasons.join('; ')} -> ${ids} -> ${selection.mode}`);
        }
    }
    if (selection.docOnly) lines.push('未运行游戏测试（纯文档/空差异）');
    else lines.push('注意：L3/L4 为子集，不等同于完整真实渲染全量验收');
    return lines.join('\n');
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isCli) {
    const args = argsToObject(process.argv.slice(2));
    const selection = selectAffected({
        base: args.base,
        files: args.files ? String(args.files).split(',').map((s) => s.trim()).filter(Boolean) : null,
    });
    const out = { ...selection, files: selection.files };
    if (args.json) process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    else process.stdout.write(formatSelection(selection) + '\n');
    if (args.explain || args['dry-run'] || true) { /* explanation always shown in text mode */ }
    process.exit(0);
}
