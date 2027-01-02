import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defaultRenderDir, projectRoot, validateReport } from './render-lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const reportPath = args.report ? resolve(String(args.report)) : resolve(defaultRenderDir(), 'render-results.json');
const outPath = args.out ? resolve(String(args.out)) : resolve(defaultRenderDir(), 'report-validation.json');
let report = null;
try { report = JSON.parse(readFileSync(reportPath, 'utf8')); } catch { report = null; }
const result = validateReport(report, {
    root: projectRoot,
    maxAgeMinutes: args['max-age-minutes'] != null ? Number(args['max-age-minutes']) : 120,
    expectedCommit: args['expected-commit'] ?? undefined,
});
const summary = {
    schema: 'pixi-v2-report-validation-v1',
    reportPath,
    ok: result.ok,
    checks: result.checks,
    failures: result.failures,
    validatedAt: new Date().toISOString(),
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
process.stdout.write(JSON.stringify({ ok: result.ok, reportPath, checks: result.checks.length, failures: result.failures.map((f) => f.label), out: outPath }, null, 2) + '\n');
process.exit(result.ok ? 0 : 1);
