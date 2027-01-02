import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(here, '..', '..');
const manifest = JSON.parse(readFileSync(resolve(here, 'baseline-manifest.json'), 'utf8'));
const map = JSON.parse(readFileSync(resolve(here, 'equivalence-map.json'), 'utf8'));
const byId = new Map(map.mappings.map((m) => [m.baselineId, m]));
const files = new Map();
for (const test of manifest.tests) {
    if (!files.has(test.file)) {
        files.set(test.file, {
            file: test.file,
            domain: test.domain,
            environment: test.environment,
            ids: [],
            tests: [],
            durationMs: 0,
            migratedIds: [],
            migratedTo: new Set(),
            browserClick: false,
            timeBoundary: false,
            refreshLoad: false,
            failureRetry: false,
        });
    }
    const f = files.get(test.file);
    f.ids.push(test.id);
    f.tests.push(test.name);
    f.durationMs += Number(test.durationMs ?? 0);
    const mapping = byId.get(test.id);
    if (mapping) {
        if (mapping.status === 'migrated') {
            f.migratedIds.push(test.id);
            f.migratedTo.add(mapping.v2File);
        }
        f.browserClick ||= !!mapping.browserClick;
        f.timeBoundary ||= !!mapping.timeBoundary;
        f.refreshLoad ||= !!mapping.refreshLoad;
        f.failureRetry ||= !!mapping.failureRetry;
    }
}
const rows = [...files.values()].map((f) => {
    const fullyMigrated = f.migratedIds.length === f.ids.length;
    const alreadyNode = f.environment === 'node' && f.migratedIds.length === 0;
    const reason = [];
    if (alreadyNode) reason.push('原测试即纯 Node（L1），无浏览器启动成本');
    if (f.browserClick) reason.push('真实点击/跨帧/面板/渲染路径需保留浏览器');
    if (f.timeBoundary) reason.push('时间边界/真实等待需保留浏览器');
    if (f.refreshLoad) reason.push('刷新/存档/页面重载需保留浏览器');
    if (!reason.length) reason.push('尚未完成等价对照或依赖浏览器页面环境');
    const priority = fullyMigrated ? 'migrated' : (alreadyNode ? 'node' : (f.durationMs >= 60000 ? 'P0' : f.durationMs >= 20000 ? 'P1' : 'P2'));
    return {
        file: f.file,
        domain: f.domain,
        environment: f.environment,
        tests: f.ids.length,
        durationMs: Math.round(f.durationMs),
        baselineIds: f.ids,
        fullyMigrated,
        alreadyNode,
        migratedIds: f.migratedIds,
        migratedTo: [...f.migratedTo].sort(),
        keepReason: reason.join('；'),
        priority,
        nextStep: fullyMigrated
            ? '原浏览器测试保留在 L5；Node 等价测试在 L2'
            : alreadyNode
                ? '保留在 L1；不占用浏览器'
                : priority === 'P0'
                ? '评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5'
                : priority === 'P1'
                    ? '按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5'
                    : '暂保持原测试；仅在出现重复成本或改动热点时迁移',
        browserClick: f.browserClick,
        timeBoundary: f.timeBoundary,
        refreshLoad: f.refreshLoad,
        failureRetry: f.failureRetry,
    };
}).sort((a, b) => b.durationMs - a.durationMs);

const totalBaselineMs = rows.reduce((n, r) => n + r.durationMs, 0);
const remaining = rows.filter((r) => !r.fullyMigrated && !r.alreadyNode);
const done = rows.filter((r) => r.fullyMigrated);
const alreadyNode = rows.filter((r) => r.alreadyNode);
const report = {
    schema: 'pixi-v2-migration-backlog-v1',
    generatedAt: new Date().toISOString(),
    baseline: {
        commit: manifest.baselineCommit,
        sourceRun: manifest.sourceRun,
        totalTests: manifest.tests.length,
        totalFiles: rows.length,
        totalDurationMs: totalBaselineMs,
        note: '成本来自 full4 原始 worker 日志（legacy=1, 6 workers, 121 文件/464 项）；不是新测耗时',
    },
    alreadyNode: {
        files: alreadyNode.length,
        tests: alreadyNode.reduce((n, r) => n + r.tests, 0),
        durationMs: alreadyNode.reduce((n, r) => n + r.durationMs, 0),
    },
    migrated: {
        files: done.map((r) => ({ file: r.file, baselineIds: r.baselineIds, durationMs: r.durationMs, migratedTo: r.migratedTo })),
        count: done.length,
        baselineTests: done.reduce((n, r) => n + r.tests, 0),
        baselineDurationMs: done.reduce((n, r) => n + r.durationMs, 0),
    },
    remaining: {
        files: remaining.length,
        tests: remaining.reduce((n, r) => n + r.tests, 0),
        durationMs: remaining.reduce((n, r) => n + r.durationMs, 0),
        priorities: {
            P0: remaining.filter((r) => r.priority === 'P0').length,
            P1: remaining.filter((r) => r.priority === 'P1').length,
            P2: remaining.filter((r) => r.priority === 'P2').length,
            node: alreadyNode.length,
        },
    },
    rows,
};
writeFileSync(resolve(here, 'migration-backlog.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

const md = [];
md.push('# V2-08 等价迁移 Backlog');
md.push('');
md.push(`基线：${manifest.baselineCommit}，${rows.length} 文件 / ${manifest.tests.length} 项，full4 原始日志合计 ${Math.round(totalBaselineMs / 1000)}s（legacy=1，6 workers）。`);
md.push(`已从浏览器等价迁移 ${done.length} 文件 / ${done.reduce((n, r) => n + r.tests, 0)} 项（基线耗时 ${Math.round(done.reduce((n, r) => n + r.durationMs, 0) / 1000)}s）；原纯 Node ${alreadyNode.length} 文件 / ${alreadyNode.reduce((n, r) => n + r.tests, 0)} 项；剩余 ${remaining.length} 文件 / ${remaining.reduce((n, r) => n + r.tests, 0)} 项（基线耗时 ${Math.round(remaining.reduce((n, r) => n + r.durationMs, 0) / 1000)}s）。`);
md.push('');
md.push('优先级：P0 ≥60s，P1 20–60s，P2 <20s；成本为基线 full4 日志中该文件全部用例耗时之和。');
md.push('');
md.push('| 优先级 | 文件 | 领域/环境 | 用例 | 基线耗时ms | 已迁移 | 保留原因 | 后续步骤 |');
md.push('|---|---|---|---:|---:|---|---|---|');
for (const r of rows) {
    md.push(`| ${r.priority === 'migrated' ? '已迁移' : (r.priority === 'node' ? '原Node' : r.priority)} | ${r.file} | ${r.domain}/${r.environment} | ${r.tests} | ${r.durationMs} | ${r.migratedIds.length ? `${r.migratedIds.join(', ')} → ${r.migratedTo.join(', ')}` : '—'} | ${r.keepReason} | ${r.nextStep} |`);
}
md.push('');
writeFileSync(resolve(projectRoot, 'test-infra/V2-MIGRATION-BACKLOG.md'), md.join('\n'), 'utf8');
process.stdout.write(`Backlog: ${rows.length} files; migrated=${done.length}; remaining=${remaining.length}; P0=${report.remaining.priorities.P0} P1=${report.remaining.priorities.P1} P2=${report.remaining.priorities.P2}\n`);
