import { trait } from './traits';
import { consumeUnits, rollGroups, treasureRules, insert, kinds, moveStack, type Stack, type World } from './exploration';

type Row = Record<string, string>;
const definitions = new Map<string, Row>();
const profiles = new Map<string, Row>();
let news: string[] = [];
let scraps: string[] = [];
export function initDevices(types: Row[], charges: Row[], headlines: Row[], recipes: Row[]) {
    news = headlines.map((row) => row.strHeadline).filter(Boolean);
    const entries = recipes.filter((row) => row.nID);
    scraps = Array(entries.length).fill('');
    for (const row of entries)
        if (row.bScrap !== '0' && +row.nID < entries.length)
            scraps[+row.nID] = '#' + row.nID + ' ' + row.strName;
    definitions.clear();
    profiles.clear();
    for (const t of types) definitions.set(t.nGroupID + '.' + t.nSubgroupID, t);
    for (const c of charges) profiles.set(c.nID, c);
}

// ItemInstance.Description checks possession conditions, while treasure tables
// can identify the entire contents of a container independently of skills.
export function identifyFinds(items: Stack[], skills: string[], conditions: number[] = []) {
    const known = new Set(conditions.map(String));
    for (const skill of skills) {
        for (const entry of (definitions.get(skill)?.aPossessConditions ?? '').split(',')) {
            const [slot, condition] = entry.split('=');
            if (slot === '214') known.add(condition);
        }
    }
    markIdentified(items, known);
}

export function markIdentified(items: Stack[], known?: Set<string>) {
    for (const item of items) {
        const row = definitions.get(item.id);
        if (row?.strDescAlt && (!known || known.has(row.nCondID))) item.identified = true;
        if (item.inside) markIdentified(item.inside, known);
    }
}

export function itemName(item: Stack) {
    const row = definitions.get(item.id);
    if (!row?.strDescAlt) return kinds[item.id].name;
    return item.identified ? row.strDescAlt : row.strDesc;
}

function profile(id: string) {
    const p = profiles.get(definitions.get(id)?.strChargeProfiles ?? '');
    return p?.strItemID === '10.3' ? p : undefined;
}

export function capacity(a: Stack): [number, number] | undefined {
    const grid = kinds[a.id].capacity;
    if (!grid || grid[0]<=0 || grid[1]<=0) return;
    if (a.id === '33.1') return [a.n, 1];
    return a.n === 1 ? grid : undefined;
}

function containsItem(root: Stack, target: Stack): boolean {
    return root === target || !!root.inside?.some(child => containsItem(child, target));
}
export function accepts(parent: Stack, item: Stack) {
    const formats = definitions.get(parent.id)?.aContentIDs.split(',') ?? [];
    return (
        !containsItem(item, parent) &&
        !!capacity(parent) &&
        formats.includes(definitions.get(item.id)!.nFormatID) &&
        (parent.id !== item.id || (item.id === '5.3' && !item.inside?.length))
    );
}

export function storeInside(parent: Stack, item: Stack, from: Stack[], x?: number, y?: number, count = item.n, rotation=0) {
    if (!accepts(parent, item)) return false;
    const inside = parent.inside ?? [];
    if (!moveStack(item, from, inside, capacity(parent)!, x, y, count, rotation)) return false;
    parent.inside = inside;
    return true;
}

// Search constructs real item instances. Embedded contents use the normal
// treasure roll, while the outer scavenge roll randomizes durability.
function foundItems(
    id: string,
    n: number,
    roll: () => number,
    depth: number,
    worn: boolean,
    suppress: boolean,
): Stack[] {
    const row = definitions.get(id)!;
    const result: Stack[] = [];
    const degrades =
        +row.fDegradePerHour !== 0 ||
        +row.fEquipDegradePerHour !== 0 ||
        (+row.fDegradePerUse > 0 && +row.fDegradePerUse < 1);
    while (n > 0) {
        // Roll each worn unit before assembling inventory stacks.
        const count = worn && degrades ? 1 : Math.min(n, kinds[id].max);
        const item: Stack = { id, n: count, x: 0, y: 0 };
        if (id === '7.0')
            item.notes = Array.from({ length: count }, () => news[Math.floor(roll() * news.length)]);
        if (id === '9.0') {
            // DataHandler.GetItemDef substitutes ordinary paper for missing recipe hints.
            const notes = Array.from(
                { length: count },
                () => scraps[Math.floor(roll() * scraps.length)],
            ).filter(Boolean);
            if (notes.length < count) result.push({ id: '86.10', n: count - notes.length, x: 0, y: 0 });
            if (!notes.length) {
                n -= count;
                continue;
            }
            item.n = notes.length;
            item.notes = notes;
        }
        const size = capacity(item);
        const table = row.nTreasureID;
        if (size && !suppress && table && table !== '3' && table !== '0') {
            for (let i = 0; i < count; i++) {
                for (const child of generateFinds(table, roll, false, depth + 1, false)) {
                    if (accepts(item, child))
                        insert((item.inside ??= []), child.id, child.n, size, undefined, undefined, child);
                }
            }
        }
        if (worn && degrades) item.condition = roll() * Number(row.fDurability || 1);
        if(row.nComponentID && !['0','3'].includes(row.nComponentID) && depth<12){
            const parts=generateFinds(row.nComponentID,roll,false,depth+1,false);
            function inherit(part:Stack){
                const k=kinds[part.id];
                if(k.hour || k.decay || (k.use>0 && k.use<1))part.condition=item.condition??1;
                part.components?.forEach(inherit);
            }
            parts.forEach(inherit);
            if(parts.length)item.components=parts;
        }
        result.push(item);
        n -= count;
    }
    return result;
}

export function generateFinds(
    table: string,
    roll = Math.random,
    reward = false,
    depth = 0,
    worn = true,
    inheritedIdentify = false,
    campIds?: number[],
): Stack[] {
    const items: Stack[] = [];
    const rules = treasureRules.get(table);
    if (!rules || depth > 12) return items;
    const identify = inheritedIdentify || rules.bIdentify === '1';
    for (const [id, n] of rollGroups(table, roll, reward)) {
        if (!id.includes('.')) {
            for (let i = 0; i < n; i++) items.push(...generateFinds(id, roll, reward, depth + 1, worn, identify, campIds));
        } else if (campIds && id.startsWith('12.')) {
            for (let i = 0; i < n; i++) campIds.push(+id.slice(3));
        } else if (kinds[id]) {
            const batch = foundItems(id, n, roll, depth, worn, rules.bSuppress === '1');
            if (identify) markIdentified(batch);
            items.push(...batch);
        }
    }
    // TreasureGroup.GenerateTreasure tries earlier compatible containers in reverse order.
    if (rules.bNested === '1') {
        for (let i = items.length - 1; i > 0; i--) {
            for (let j = i - 1; j >= 0; j--) if (storeInside(items[j], items[i], items)) break;
        }
    }
    return items;
}

export function insertFound(list: Stack[], id: string, n: number, roll: () => number) {
    return foundItems(id, n, roll, 0, true, false).every((a) =>
        insert(list, a.id, a.n, false, undefined, undefined, a),
    );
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

// ItemHardware.CheckSoftwareAccessible, also used when a shop appraises a device.
export function softwareVisible(a:Stack) {
    if (!a.id.startsWith('8.')) return true;
    if (['8.3','8.7','8.11','8.15'].includes(a.id)) return false;
    const row=definitions.get(a.id);
    const cost=profile(a.id);
    return !!(row?.vUseSlots && !row.strName.includes('locked') && units(a)>0 &&
        cost && (+cost.fPerHour || +cost.fPerHourEquipped));
}

export function fileDetails(file:Stack) {
    const row=definitions.get(file.id);
    if (!row || !digitalFile(file)) return '';
    return row.strName+' · '+row.strDesc+' · $'+kinds[file.id].value;
}
export function digitalFile(a:Stack) { return /^(35|36)\./.test(a.id); }
export function sendFile(from:Stack,to:Stack,file:Stack) {
    if (from===to || !from.inside?.includes(file) || !digitalFile(file)) return false;
    if (![from,to].every(a=>a.id.startsWith('8.') && softwareVisible(a))) return false;
    return storeInside(to,file,from.inside);
}

export function powered(a: Stack) {
    return units(a) >= useCost(a.id);
}

export function discharge(a: Stack) {
    if (!powered(a)) return false;
    drain(a, useCost(a.id));
    return true;
}

export function lidTarget(id:string) {
    return definitions.get(id)?.aSwitchIDs.split(',').find(s=>/^(Open|Close)=/.test(s))?.split('=')[1];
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

export function tickDevices(list: Stack[],seen=new Set<Stack>()) {
    for (const a of list) {
        if (seen.has(a)) continue;
        seen.add(a);
        if (a.components) tickDevices(a.components,seen);
        if (a.inside) tickDevices(a.inside,seen);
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
    return { id: s.gear[slot], identified: s.identifiedGear?.[slot], inside: s.loaded?.[slot], x: 0, y: 0, n: 1 };
}
export function tickEquipment(s: World,seen=new Set<Stack>()) {
    tickDevices(s.pack,seen);
    for (const tile of Object.values(s.camps))
        for (const site of tile.sites) tickDevices(site.items,seen);
    for (const list of Object.values(s.ground)) tickDevices(list,seen);
    for (const slot of Object.keys(s.loaded)) {
        if (!s.gear[slot]) continue;
        const a = equipped(s, slot);
        tickDevices([a],seen);
        ageFilter(a);
        s.gear[slot] = a.id;
    }
}
export function lighting(s: World) {
    return ['照明','手持','副手'].some(slot=>['34.1','8.18','8.19'].includes(s.gear[slot]) &&
        units(equipped(s,slot))>0) ? 0.8 : 0;
}
export function minimumLight(s: World, skills: string[]) {
    return s.gear['眼部'] === '102.3' && units(equipped(s, '眼部')) ? 0.1 : Math.max(0.1,0.5+trait(s,'MinLightLevel',skills));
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
    return [...s.pack, ...['照明','手持','副手'].map(slot=>equipped(s,slot))].some((a) => {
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
    return (definitions.get(id)?.strChargeProfiles ?? '')
        .split(',')
        .filter(Boolean)
        .map((id) => {
            const p = profiles.get(id)!;
            return {
                id: p.strItemID,
                count: Math.max(
                    0,
                    +p.fPerUse * uses + (+p.fPerHour + +p.fPerHourEquipped) * hours + +p.fPerHex * hexes,
                ),
            };
        });
}
export function spendSearchCharge(a: Stack, id: string, count: number) {
    if (a.id === id) {
        a.condition = Math.max(0, (a.condition ?? 1) - count);
        if (a.durability) a.durability[0]=a.condition;
    }
    else spend(a, id, count);
}
export function spend(a: Stack, id: string, count: number) {
    if (id === '10.3') return drain(a, count);
    const list = a.inside ?? [];
    for (const b of [...list]) {
        if (b.id !== id) continue;
        const n = Math.min(count, b.n);
        consumeUnits(b,n);
        count -= n;
        if (!b.n) list.splice(list.indexOf(b), 1);
        if (!count) break;
    }
}

export function ageFilter(a:Pick<Stack,"id"|"inside">){
        if (a.id==='102.6') {
            const filter=a.inside?.find(b=>b.id==='40.0');
            if (filter) {
                filter.condition=(filter.condition??1)-Number(profiles.get('32')?.fPerHourEquipped??0);
                if (filter.condition<=1e-8) {filter.id='40.1';delete filter.condition;}
            }
        }
}
