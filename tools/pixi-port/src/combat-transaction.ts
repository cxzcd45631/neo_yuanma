export type CombatTransactionKind = 'battle-create' | 'battle-move' | 'battle-move-audit' | 'battle-check' | 'battle-attack' | 'battle-ai-attack' | 'battle-turn' | 'battle-order' | 'battle-movement' | 'battle-exit' | 'battle-death-audit' | 'battle-ai-death' | 'battle-player-death' | 'battle-equipment' | 'battle-ai-selection' | 'battle-exchange' | 'battle-response' | 'battle-formula' | 'snapshot-audit' | 'save-game' | 'load-game';
export type CombatTransactionStatus = 'committed' | 'refused' | 'rolled-back' | 'read-only';

export type CombatTransactionRng = (() => number) & {
    snapshot?: () => number;
    restore?: (index: number) => void;
};

export type CombatTransactionRecord = {
    sequence: number;
    kind: CombatTransactionKind;
    action: string;
    status: CombatTransactionStatus;
    applied: boolean;
    reason: string;
    rngDraws: number;
    rngCommitted: number;
    rngCursor: number;
    stateUnchanged: boolean;
    invariantChecked: boolean;
    detail: Record<string, unknown>;
};

let transactionSequence = 0;

// A transaction boundary for combat models: capture a core-state fingerprint
// and RNG cursor, preflight, optionally apply, validate invariants, and restore
// both RNG and model state on refusal, failure or unexpected core mutation.
// Only verifiable model-only operations may commit; world settlement remains
// blocked until equipment/wounds/drops semantics are complete.
export function runCombatTransaction<T>(input: {
    kind: CombatTransactionKind;
    action: string;
    rng: CombatTransactionRng;
    capture: () => string;
    preflight: (rng: () => number) => { ok: true; value: T } | { ok: false; reason: string; detail?: Record<string, unknown> };
    apply?: (value: T, rng: () => number) => void;
    validate?: (value: T) => string | null;
    restore?: () => void;
    detail?: (value: T | null) => Record<string, unknown>;
    readOnlyReason?: string;
    commitReason?: string;
    // Only verifiable settlement transactions may commit expected world-state
    // mutations; model/read-only transactions keep the core-state guard.
    allowStateChange?: boolean;
}): { record: CombatTransactionRecord; value: T | null; rngCursor: number } {
    const sequence = ++transactionSequence;
    const before = input.capture();
    const rng = input.rng;
    const rngBefore = rng.snapshot ? rng.snapshot() : 0;
    let draws = 0;
    const counted = () => {
        draws++;
        return rng();
    };
    const rollback = () => {
        if (rng.restore) rng.restore(rngBefore);
        input.restore?.();
    };
    const cursor = () => rng.snapshot ? rng.snapshot() : rngBefore;
    const base = {
        sequence, kind: input.kind, action: input.action,
    };
    try {
        const pre = input.preflight(counted);
        if (!pre.ok) {
            // Refusals always restore the full snapshot and RNG cursor, even when
            // preflight mutated state before deciding to refuse.
            rollback();
            const unchanged = input.capture() === before;
            const status: CombatTransactionStatus = draws > 0 ? 'rolled-back' : 'refused';
            const record: CombatTransactionRecord = {
                ...base, status, applied: false, reason: pre.reason,
                rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
                stateUnchanged: unchanged, invariantChecked: true,
                detail: pre.detail ?? input.detail?.(null) ?? {},
            };
            return { record, value: null, rngCursor: record.rngCursor };
        }
        if (input.kind === 'battle-formula' || !input.apply) {
            const error = input.validate?.(pre.value) ?? null;
            const unchanged = input.capture() === before;
            if (error || !unchanged || draws > 0) {
                rollback();
                const record: CombatTransactionRecord = {
                    ...base, status: 'rolled-back',
                    applied: false,
                    reason: error ?? (draws > 0 ? '只读事务不应消耗随机数' : '只读事务改变了核心状态'),
                    rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
                    stateUnchanged: input.capture() === before, invariantChecked: true,
                    detail: input.detail?.(pre.value) ?? {},
                };
                return { record, value: null, rngCursor: record.rngCursor };
            }
            const record: CombatTransactionRecord = {
                ...base, status: 'read-only', applied: false,
                reason: input.readOnlyReason ?? '只读事务：不提交世界状态',
                rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
                stateUnchanged: true, invariantChecked: true,
                detail: input.detail?.(pre.value) ?? {},
            };
            return { record, value: pre.value, rngCursor: record.rngCursor };
        }
        input.apply(pre.value, counted);
        const error = input.validate?.(pre.value) ?? null;
        if (error) {
            rollback();
            const record: CombatTransactionRecord = {
                ...base, status: 'rolled-back', applied: false, reason: error,
                rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
                stateUnchanged: input.capture() === before, invariantChecked: true,
                detail: input.detail?.(pre.value) ?? {},
            };
            return { record, value: null, rngCursor: record.rngCursor };
        }
        const after = input.capture();
        if (after !== before && !input.allowStateChange) {
            rollback();
            const record: CombatTransactionRecord = {
                ...base, status: 'rolled-back', applied: false,
                reason: '事务提交改变了核心世界状态；当前阶段没有可验证的世界结算，已回滚',
                rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
                stateUnchanged: input.capture() === before, invariantChecked: true,
                detail: input.detail?.(pre.value) ?? {},
            };
            return { record, value: null, rngCursor: record.rngCursor };
        }
        const finalCursor = cursor();
        const record: CombatTransactionRecord = {
            ...base, status: 'committed', applied: true,
            reason: input.commitReason ?? '模型事务已提交',
            rngDraws: draws, rngCommitted: Math.max(0, finalCursor - rngBefore), rngCursor: finalCursor,
            stateUnchanged: after === before, invariantChecked: true,
            detail: input.detail?.(pre.value) ?? {},
        };
        return { record, value: pre.value, rngCursor: finalCursor };
    } catch (error) {
        rollback();
        const reason = error instanceof Error ? error.message : String(error);
        const record: CombatTransactionRecord = {
            ...base, status: 'rolled-back', applied: false,
            reason: '事务异常并回滚: ' + reason,
            rngDraws: draws, rngCommitted: 0, rngCursor: cursor(),
            stateUnchanged: input.capture() === before, invariantChecked: true,
            detail: input.detail?.(null) ?? {},
        };
        return { record, value: null, rngCursor: record.rngCursor };
    }
}
