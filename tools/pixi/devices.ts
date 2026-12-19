import { drawLoot, insert, kinds, moveStack, type Stack, type World } from './exploration';

type Row = Record<string, string>;
const definitions = new Map<string, Row>();
const profiles = new Map<string, Row>();
export function initDevices(types: Row[], charges: Row[]) {
    definitions.clear();
    profiles.clear();
    for (const t of types) definitions.set(t.nGroupID + '.' + t.nSubgroupID, t);
    for (const c of charges) profiles.set(c.nID, c);
}

function profile(id: string) {
    const p = profiles.get(definitions.get(id)?.strChargeProfiles ?? '');
    return p?.strItemID === '10.3' ? p : undefined;
}

export function capacity(a: Stack): [number, number] | undefined {
    const grid = kinds[a.id].capacity;
    if (!grid || grid[0] > 10 || grid[1] > 10) return;
    if (a.id === '33.1') return [a.n, 1];
    return a.n === 1 ? grid : undefined;
}

export function accepts(parent: Stack, item: Stack) {
    const formats = definitions.get(parent.id)?.aContentIDs.split(',') ?? [];
    return (
        parent !== item &&
        !!capacity(parent) &&
        formats.includes(definitions.get(item.id)!.nFormatID) &&
        (parent.id !== item.id || (item.id === '5.3' && !item.inside?.length))
    );
}

export function storeInside(parent: Stack, item: Stack, from: Stack[], x?: number, y?: number) {
    if (!accepts(parent, item)) return false;
    const inside = parent.inside ?? [];
    if (!moveStack(item, from, inside, capacity(parent)!, x, y)) return false;
    parent.inside = inside;
    return true;
}

// Search rolls equipment contents separately from the outer site table.
export function insertFound(list: Stack[], id: string, n: number, roll: () => number) {
    if (!kinds[id].capacity || !(/^(10|28|29|30|33|60)\./.test(id) || switchTarget(id) || profile(id))) {
        return insert(list, id, n, false);
    }
    const table = definitions.get(id)!.nTreasureID;
    while (n > 0) {
        const count = Math.min(n, kinds[id].max);
        const item: Stack = { id, n: count, x: 0, y: 0 };
        fillEquipment(item, table, roll);
        if (!insert(list, id, count, false, undefined, undefined, item)) return false;
        n -= count;
    }
    return true;
}

function fillEquipment(item: Stack, table: string, roll: () => number) {
    const size = capacity(item);
    if (!size || !table || table === '3') return;
    const inside: Stack[] = [];
    for (let i = 0; i < item.n; i++) {
        for (const [id, n] of drawLoot(table, roll)) {
            if (!/^(10|33|35)\./.test(id) && !['86.8', '86.9'].includes(id)) continue;
            if (accepts(item, { id, n, x: 0, y: 0 })) insert(inside, id, n, size);
        }
    }
    for (const a of inside) {
        if (a.id.startsWith('33.') || a.id === '10.2')
            fillEquipment(a, definitions.get(a.id)!.nTreasureID, roll);
    }
    if (inside.length) item.inside = inside;
}

export function units(item: Stack): number {
    if (item.id === '10.3') return item.n;
    return (item.inside ?? []).reduce((n, a) => n + units(a), 0);
}

function drain(item: Stack, amount: number) {
    const list = item.inside ?? [];
    for (const child of [...list]) {
        if (!amount) break;
        const n = Math.min(amount, units(child));
        if (child.id === '10.3') child.n -= n;
        else if (n) drain(child, n);
        if (!child.n) list.splice(list.indexOf(child), 1);
        amount -= n;
    }
}

export function useCost(id: string) {
    return Math.max(0, Number(profile(id)?.fPerUse ?? 0));
}

export function powered(a: Stack) {
    return units(a) >= useCost(a.id);
}

export function discharge(a: Stack) {
    if (!powered(a)) return false;
    drain(a, useCost(a.id));
    return true;
}

export function switchTarget(id: string) {
    return definitions
        .get(id)
        ?.aSwitchIDs.split(',')
        .find((s) => /^(On|Off)=/.test(s))
        ?.split('=')[1];
}

export function toggle(a: Stack) {
    const next = switchTarget(a.id);
    if (!next || !kinds[next] || units(a) < 0.1 * Number(profile(next)?.fPerHour ?? 0)) return false;
    a.id = next;
    return true;
}

export function checkPower(list: Stack[]) {
    for (const a of list) {
        if (a.inside) checkPower(a.inside);
        if (switchTarget(a.id) && units(a) < 0.1 * Number(profile(a.id)?.fPerHour ?? 0)) toggle(a);
    }
}

export function tickDevices(list: Stack[]) {
    for (const a of list) {
        if (a.inside) tickDevices(a.inside);
        const rate = Number(profile(a.id)?.fPerHour ?? 0);
        if (rate < 0 && kinds[a.id].capacity) {
            insert((a.inside ??= []), '10.3', -rate, kinds[a.id].capacity!);
        } else if (rate > 0 && switchTarget(a.id)) {
            drain(a, rate);
            if (units(a) < 0.1 * rate) toggle(a);
        }
    }
}

export function powerInfo(a: Stack) {
    const cost = useCost(a.id);
    const rate = Number(profile(a.id)?.fPerHour ?? 0);
    if (!cost && !rate && !switchTarget(a.id) && !a.id.startsWith('33.')) return '';
    return (
        ' · 电量 ' +
        units(a) +
        (cost
            ? ' · 每次耗电 ' + cost
            : rate
              ? ' · 每小时' + (rate < 0 ? '充电 ' : '耗电 ') + Math.abs(rate)
              : '')
    );
}

export function prepareTester(a: Stack) {
    a.inside = [{ id: '33.1', x: 0, y: 0, n: 1, inside: [{ id: '10.3', x: 0, y: 0, n: 1 }] }];
}

// Equipped containers retain their own inventory when moved between slots.
export function equipped(s: World, slot: string): Stack {
    return { id: s.gear[slot], inside: s.loaded?.[slot], x: 0, y: 0, n: 1 };
}
export function tickEquipment(s: World) {
    tickDevices(s.pack);
    for (const list of Object.values(s.ground)) tickDevices(list);
    for (const slot of Object.keys(s.loaded)) {
        if (!s.gear[slot]) continue;
        const a = equipped(s, slot);
        tickDevices([a]);
        s.gear[slot] = a.id;
    }
}
export function lighting(s: World) {
    const id = s.gear['照明'];
    return ['34.1', '8.18', '8.19'].includes(id) && units(equipped(s, '照明')) > 0 ? 0.8 : 0;
}
export function minimumLight(s: World, skills: string[]) {
    return skills.includes('91.10') || (s.gear['眼部'] === '102.3' && units(equipped(s, '眼部'))) ? 0.1 : 0.5;
}
const apps: Record<string, string[]> = {
    '8.9': ['35.4', '35.5', '8.18'],
    '8.13': ['35.6', '35.7', '8.19'],
};
export function flashlightMode(a: Stack) {
    const app = apps[a.id];
    if (app && units(a) && a.inside?.some((b) => b.id === app[0])) return app[2];
    return Object.keys(apps).find((id) => apps[id][2] === a.id);
}
export function navigation(s: World) {
    return [...s.pack, equipped(s, '照明')].some((a) => {
        const app = apps[a.id] ?? apps[flashlightMode(a) ?? ''];
        return app && units(a) > 0 && a.inside?.some((b) => b.id === app[1]);
    });
}

export function requirements(ids = '') {
    return ids
        .split(',')
        .filter(Boolean)
        .map((id) => {
            const p = profiles.get(id)!;
            return { id: p.strItemID, count: +p.fPerUse };
        });
}
export function enough(a: Stack, id: string, count: number) {
    if (a.id === id) return count <= (a.condition ?? 1) * a.n;
    return id === '10.3'
        ? units(a) >= count
        : (a.inside ?? []).reduce((v, b) => v + (b.id === id ? b.n : 0), 0) >= count;
}
export function searchChargeRequirements(id: string, uses: number, hours: number, hexes: number) {
    return (definitions.get(id)?.strChargeProfiles ?? '').split(',').filter(Boolean).map(id => {
        const p = profiles.get(id)!;
        return { id: p.strItemID, count: Math.max(0, +p.fPerUse * uses +
            (+p.fPerHour + +p.fPerHourEquipped) * hours + +p.fPerHex * hexes) };
    });
}
export function spendSearchCharge(a: Stack, id: string, count: number) {
    if (a.id === id) a.condition = Math.max(0, (a.condition ?? 1) - count);
    else spend(a, id, count);
}
export function spend(a: Stack, id: string, count: number) {
    if (id === '10.3') return drain(a, count);
    const list = a.inside ?? [];
    for (const b of [...list]) {
        if (b.id !== id) continue;
        const n = Math.min(count, b.n);
        b.n -= n;
        count -= n;
        if (!b.n) list.splice(list.indexOf(b), 1);
        if (!count) break;
    }
}
