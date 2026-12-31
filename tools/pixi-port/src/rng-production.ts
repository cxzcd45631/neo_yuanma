const productionRngs = new WeakSet<object>();

export function markProductionRng<T extends (...args: never[]) => number>(fn: T): T {
    productionRngs.add(fn as unknown as object);
    return fn;
}

export function isProductionRng(fn: unknown): boolean {
    return fn === Math.random ||
        (typeof fn === 'function' && productionRngs.has(fn as unknown as object));
}
