import { appendFileSync, mkdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const dir = process.env.PIXI_V2_METRICS_DIR;
export const metrics = {
    enabled: !!dir,
    startedAt: performance.now(),
    counters: {
        newContext: 0, pageOpen: 0, gotoCount: 0, gotoMs: 0,
        evaluateCalls: 0, evaluateBytes: 0, evaluateBytesSamples: 0, evaluateMs: 0,
        stateReads: 0, stateBytes: 0, stateBytesSamples: 0, stateMs: 0,
        waitPhaseCalls: 0, waitPhaseMs: 0,
        fixedWaitCalls: 0, fixedWaitMs: 0,
        newPageMs: 0,
    },
    add(name, value = 1) {
        if (!this.enabled) return;
        this.counters[name] = (this.counters[name] ?? 0) + value;
    },
    flush() {
        if (!this.enabled) return;
        try {
            mkdirSync(dir, { recursive: true });
            const file = basename(process.argv[1] ?? 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
            const out = resolve(dir, `${file}-${process.pid}.jsonl`);
            appendFileSync(out, JSON.stringify({
                file: process.argv[1] ?? null,
                pid: process.pid,
                elapsedMs: Math.round(performance.now() - this.startedAt),
                counters: this.counters,
            }) + '\n');
        } catch { /* metrics are best-effort and never fail a test */ }
    },
};
process.once('exit', () => metrics.flush());
