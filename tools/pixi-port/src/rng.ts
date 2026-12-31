// DM.Rand (src/DM.as:730-746) modes used by treasure, equipment and AI spawn.
export const DM_RAND = {
    FLAT: 0,
    LOW: 1,
    MID: 2,
    HIGH: 3,
} as const;

export type DmRandKind = (typeof DM_RAND)[keyof typeof DM_RAND];

export function dmRand(kind: number, raw: number): number {
    switch (kind) {
        case DM_RAND.LOW:
            return raw * raw;
        case DM_RAND.HIGH:
            return 1 - raw * raw;
        case DM_RAND.MID: {
            const centered = 2 * raw - 1;
            return 0.5 * centered * centered * centered + 0.5;
        }
        default:
            return raw;
    }
}

export type LootRollTrace = {
    seq: number;
    site: string;
    kind: number;
    raw: number;
    value: number;
    tableId?: string;
    groupIndex?: number;
    entryId?: string;
    depth?: number;
    detail?: string;
};
