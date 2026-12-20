import { shopAt } from './economy';
import {disabledLimb} from './medicine';
import { powered, markIdentified, useCost, discharge } from './devices';
import { shelter,degradeParts,consumeUnits, unitWear, kinds, location, terrainName, drawLoot, insert, type World, type Stack } from './exploration';
import { sky } from './climate';

type Row = Record<string, string>;
type Part = { count: number; ids: string[]; name?: string; tool?: boolean };
type Recipe = {
    secret?:string; alternatives?:string[]; temporary?:string;
    id?: string;
    name: string;
    identify?:boolean;
    cost: number;
    parts: Part[];
    output: string;
    hidden?: string;
    category?: string;
    table?: string;
    preview?: string;
    degrade?: boolean;
    reverse?: number;
    transfer?: boolean;
    destroyed?: string[];
};
export const book: Recipe[] = [];
const defaults = new Map<string, Stack[]>();

// Player.AddRecipe records the public recipe for a hidden variant.
export function learnRecipe(s: World, id: string) {
    const seen = new Set<string>();
    while (!seen.has(id)) {
        seen.add(id);
        const recipe = book.find(r => r.id === id);
        if (!recipe) return;
        if (!recipe.hidden) {
            if (!s.knownRecipes.includes(id)) s.knownRecipes.push(id);
            return;
        }
        id = recipe.hidden;
    }
}

export function readRecipes(types: Row[], recipes: Row[], rules: Row[], loot: Row[]) {
    book.length = 0;
    defaults.clear();
    const groups = new Map<string, Part>();
    const items = types
        .filter((t) => t.nGroupID)
        .map((t) => {
            const id = t.nGroupID + '.' + t.nSubgroupID;
            if (t.nComponentID && t.nComponentID !== '3') {
                const table = loot.find((v) => v.id === t.nComponentID)?.aTreasures;
                if (table)
                    defaults.set(
                        id,
                        table
                            .split(',')
                            .map((entry) => {
                                const [id, , qty] = entry.split('x');
                                return { id, n: +qty.split('-')[0], x: 0, y: 0 };
                            })
                            .filter((v) => kinds[v.id] && v.n > 0),
                    );
            }
            return { id, props: new Set((t.vProperties || '').split(',')) };
        });
    for (const rule of rules.filter((r) => r.nID)) {
        const need = rule.strRequiredProps.split('&').filter(Boolean);
        const reject = rule.strForbidProps.split('&').filter(Boolean);
        const ids = items
            .filter((t) => need.every((k) => t.props.has(k)) && !reject.some((k) => t.props.has(k)))
            .map((t) => t.id)
            .sort((a, b) => kinds[a].value - kinds[b].value);
        groups.set(rule.nID, { count: 1, name: rule.strName, ids });
    }
    function parse(text: string, tool: boolean) {
        return text
            .split('+')
            .filter(Boolean)
            .map((pair) => {
                const [n, key] = pair.split('x');
                const part = groups.get(key);
                if (!part) throw Error('未知材料 ' + key);
                return { ...part, count: +n, tool };
            });
    }
    for (const r of recipes.filter((r) => r.nID)) {
        const preview = loot.find((t) => t.id === r.nTreasureID)!.aTreasures;
        book.push({
            id: r.nID,secret:r.strSecretName,alternatives:r.vAlsoTry?.split(',').filter(Boolean),
            temporary:r.nTempTreasureID!=='3'?loot.find(t=>t.id===r.nTempTreasureID)?.aTreasures:undefined,
            hidden: +r.nHiddenID > 0 ? r.nHiddenID : undefined,
            name: r.strName,
            category: r.strType || '其他',
            identify:r.bIdentify==='1',cost: +r.fHours,
            parts: [...parse(r.strConsumed, false), ...parse(r.strTools, true)],
            output: preview.split('x')[0],
            preview,
            table: r.nTreasureID,
            degrade: r.bDegradeOutput === '1',
            reverse: +r.nReverse,
            transfer: r.bTransferComponents === '1',
            destroyed: r.strDestroyed
                .split('+')
                .filter(Boolean)
                .flatMap((id) => groups.get(id)!.ids),
        });
    }
    // Preserve the original nine quick slots, followed by the remaining XML rows.
    const quick = ['35', '19', '26', '20', '46', '51', '36', '37', '39'];
    const order = (r: Recipe) => (quick.includes(r.id!) ? quick.indexOf(r.id!) : 100 + Number(r.id));
    book.sort((a, b) => order(a) - order(b));
}

export function surroundings(s: World, skills: string[]) {
    const ids = [...skills];
    const fire = s.fires[location(s)];
    if (fire) ids.push(fire < 0.1 ? '97.1' : '97.0');
    const terrain = terrainName(s);
    if (/树林|森林|林中/.test(terrain)) ids.push('25.3');
    // Prefer the actual source rolled by terrain tables 309 and 311.
    const source=s.ground[location(s)]?.find(a=>/^25\.[012]$/.test(a.id));
    if (source) ids.push(source.id);
    else if (/湖|平原\(水\)/.test(terrain)) ids.push('25.2');
    else if (/沼泽/.test(terrain)) ids.push('25.1');
    else if (/水源/.test(terrain)) ids.push('25.0');
    if (!s.cloud && [1, 2].includes(sky(s).period)) ids.push('25.5');
    return ids;
}

function flatten(list: Stack[]): Stack[] {
    return list.flatMap((item) => [item, ...flatten(item.inside ?? [])]);
}
function equippedMaterials(s:World){
    return Object.entries(s.gear).filter(([,id])=>!kinds[id].locked).map(([slot,id])=>({
        slot,id,n:1,x:0,y:0,inside:slot==='背包'?s.pack:s.loaded[slot],condition:s.condition[slot],
        components:s.components[slot],identified:s.identifiedGear[slot]
    }));
}
export function materials(s:World){
    const camp=s.camps[location(s)];
    const roots=[s.ground[location(s)]??[],s.pack,...Object.values(s.loaded),camp?.sites[camp.selected]?.items??[]];
    return [...new Set(flatten(roots.flat())),...equippedMaterials(s)];
}
export function canCraft(s:World){
    return s.ap>0 && !(disabledLimb(s,'左臂') && disabledLimb(s,'右臂'));
}
export function stock(s: World, skills: string[] = []) {
    const counts = new Map<string, number>();
    function add(id: string, n: number) {
        counts.set(id, (counts.get(id) ?? 0) + n);
    }
    for (const item of materials(s)) add(item.id, item.n);
    for (const id of surroundings(s, skills))
        if (!id.startsWith('25.') || !counts.has(id)) add(id, 1);
    return counts;
}

export function toolStock(s: World, id: string) {
    return materials(s).reduce(
        (n, a) => n + (a.id === id && powered(a) ? a.n : 0),
        0,
    );
}

// Augmenting paths let a scarce item move from a flexible slot to a strict one.
// Tools may serve several different requirements, e.g. screwdriver and pliers.
export function planRecipe(s: World, r: Recipe, skills: string[] = [],preferred?:Stack) {
    if (preferred) r={...r,parts:r.parts.map(p=>({...p,ids:p.ids.slice().sort((a,b)=>Number(b===preferred.id)-Number(a===preferred.id))}))};
    const counts = stock(s, skills);
    const consumable = new Map(counts);
    for (const item of materials(s)) {
        if (r.id?.startsWith('undo/') ? reverseRecipe(item)?.preview!==r.preview : item.inside?.length) consumable.set(item.id, consumable.get(item.id)! - item.n);
    }

    const plan: string[][] = r.parts.map(() => []);
    const owners = new Map<string, number[]>();
    function assign(i: number, seen: Set<string>): boolean {
        for (const id of r.parts[i].ids) {
            const count = consumable.get(id);
            if (!count || seen.has(id)) continue;
            seen.add(id);
            const used = owners.get(id) ?? [];
            owners.set(id, used);
            if (used.length < count) {
                used.push(i);
                return true;
            }
            for (let j = 0; j < used.length; j++)
                if (assign(used[j], seen)) {
                    used[j] = i;
                    return true;
                }
        }
        return false;
    }
    for (const [i, p] of r.parts.entries()) {
        if (!p.tool) for (let j = 0; j < p.count; j++) if (!assign(i, new Set())) return null;
    }
    for (const [i, p] of r.parts.entries()) {
        if (p.tool) {
            for (const id of p.ids) {
                const n = Math.min(
                    p.count - plan[i].length,
                    (useCost(id) ? toolStock(s, id) : (counts.get(id) ?? 0)) -
                        (owners.get(id)?.length ?? 0),
                );
                for (let j = 0; j < n; j++) plan[i].push(id);
                if (plan[i].length === p.count) break;
            }
            if (plan[i].length !== p.count) return null;
        }
    }
    for (const [id, slots] of owners) for (const i of slots) plan[i].push(id);
    return plan;
}

export function autoRecipe(s:World,r:Recipe,skills:string[]=[],preferred?:Stack) {
    for (const candidate of [r,...(r.alternatives??[]).map(id=>book.find(v=>v.id===id))]) {
        if (!candidate) continue;
        const plan=planRecipe(s,candidate,skills,preferred);
        if (plan && (!preferred||plan.flat().includes(preferred.id))) return {recipe:candidate,plan};
    }
}
// Match the exact items already selected, including repeated IDs. Never turn a
// tool into consumable material when browsing another result.
export function matchingYields(recipes:Recipe[],source:Recipe,groups:string[][]) {
    if (source.parts.some((p,i)=>groups[i]?.length!==p.count)) return [];
    const items=source.parts.flatMap((p,i)=>groups[i].map(id=>({id,tool:!!p.tool})));
    const matches:{index:number;plan:string[][]}[]=[];
    recipes.forEach((r,index)=>{
        if (r.parts.reduce((n,p)=>n+p.count,0)!==items.length) return;
        const owners=items.map(()=>-1);
        function assign(part:number,seen:Set<number>):boolean {
            const p=r.parts[part];
            for (const [i,item] of items.entries()) {
                if (seen.has(i) || item.tool!==!!p.tool || !p.ids.includes(item.id)) continue;
                seen.add(i);
                if (owners[i]===-1 || assign(owners[i],seen)) {
                    owners[i]=part;
                    return true;
                }
            }
            return false;
        }
        for (const [i,p] of r.parts.entries())
            for (let n=0;n<p.count;n++) if (!assign(i,new Set())) return;
        const plan:string[][]=r.parts.map(()=>[]);
        owners.forEach((part,i)=>plan[part].push(items[i].id));
        matches.push({index,plan});
    });
    return matches;
}
export function productList(r: Recipe) {
    if (r.temporary) r={...r,preview:r.temporary};
    if (!r.preview) return [kinds[r.output].name];
    return r.preview.split(',').map((group) => {
        let remaining = 1;
        return group
            .split('|')
            .map((entry) => {
                const [id, chance, amount] = entry.split('x');
                const probability = Math.min(remaining, +chance);
                remaining -= probability;
                const [lo, hi = lo] = amount.split('-');
                return (
                    (kinds[id]?.name ?? id) +
                    ' ×' +
                    (lo === hi ? lo : amount) +
                    (probability < 1 ? ' (' + Math.round(probability * 100) + '%)' : '')
                );
            })
            .join(' / ');
    });
}

export function reverseRecipe(item: Stack): Recipe | undefined {
    const original = book.find((r) => r.reverse && r.output === item.id);
    const components = item.components ?? defaults.get(item.id);
    if (!original || !components?.length) return;
    const totals = new Map<string, number>();
    for (const v of components) totals.set(v.id, (totals.get(v.id) ?? 0) + v.n);
    return {
        ...original,
        name: '拆解 · ' + original.name,temporary:undefined,alternatives:[],secret:undefined,
        parts: [
            { count: 1, ids: [item.id], name: original.name },
            ...original.parts.filter((p) => p.tool && original.reverse === 2),
        ],
        id: 'undo/' + original.id,
        preview: [...totals].map(([id, n]) => id + 'x1x' + n).join(','),
        output: components[0].id,
        table: undefined,
        reverse: 0,
    };
}

// Work against copies so a missing tool or a full output grid cannot eat inputs.
export function craft(s: World, r: Recipe, groups: string[][], skills: string[] = [],preferred?:Stack) {
    if (shopAt(s)) return '商店中不能制造。';
    if (!canCraft(s)) return s.ap<=0?'行动点不足。':'双臂失能，无法制作。';
    const key = location(s);
    const tile=s.camps[key],site=tile?.sites[tile.selected];
    const [floor,pack,loaded,camp,components]=structuredClone([s.ground[key]??[],s.pack,s.loaded,site?.items??[],s.components] as const);
    const gear = { ...s.gear },
        condition = { ...s.condition };
    const virtual = surroundings(s, skills);
    const equipped=equippedMaterials({...s,pack,loaded,components});
    const inputs:Stack[]=[...new Set(flatten([...floor,...pack,...Object.values(loaded).flat(),...camp])),...equipped];
    const used: Stack[] = [];
    const tools = new Map<string, number>();
    let fire = s.fires[key] ?? 0;
    const undo = r.id?.startsWith('undo/');
    if (preferred) {
        const index=materials(s).indexOf(preferred);
        if (index<0 || !groups.flat().includes(preferred.id) || !preferred.n ||
            (undo && reverseRecipe(preferred)?.preview!==r.preview) ||
            (!undo && preferred.inside?.length && groups.some((g,i)=>!r.parts[i].tool && g.includes(preferred.id))) ||
            (groups.some((g,i)=>r.parts[i].tool && g.includes(preferred.id)) && !powered(preferred)))
            return '指定材料已移动或不适用。';
        inputs.unshift(...inputs.splice(index,1));
    }
    const find = (id: string) => inputs.find((a) => a.id === id && a.n > 0 && !a.inside?.length);
    for (const [i, part] of r.parts.entries()) {
        const group = groups[i];
        if (!group || group.length !== part.count) return '材料不足：' + part.name;
        const counts = new Map<string, number>();
        for (const id of group) {
            if (!part.ids.includes(id)) return '材料不符合配方。';
            if (part.tool) {
                counts.set(id, (counts.get(id) ?? 0) + 1);
                continue;
            }
            if (virtual.includes(id) && id.startsWith('97.') && fire) {
                fire = 0;
                virtual.splice(virtual.indexOf(id), 1);
                continue;
            }
            const a = undo
                ? inputs.find(
                      (v) =>
                          v.id === id && v.n && reverseRecipe(v)?.preview === r.preview,
                  )
                : find(id);
            if (!a) return '材料不足：' + kinds[id].name;
            used.push({ ...a, n: 1, durability:undefined, components: a.components ?? defaults.get(id) });
            consumeUnits(a,1);
            const source=equipped.find(v=>v===a);
            if(source){delete gear[source.slot];delete condition[source.slot];}
        }
        for (const [id, n] of counts) tools.set(id, Math.max(tools.get(id) ?? 0, n));
    }
    const worn: Stack[] = [];
    for (const [id, n] of tools) {
        if (n === 1 && virtual.includes(id)) continue;
        const candidates = inputs.filter((a) => a.id === id && a.n > 0 && powered(a) && !('slot' in a));
        const slot = Object.keys(gear).find((k) => gear[k] === id);
        let remaining = n;
        for (const a of candidates) {
            if (!remaining) break;
            const count = Math.min(remaining, a.n);
            if (useCost(id) && !discharge(a)) return '需要电池电量。';
            degradeParts(a.components,'use');
            if (kinds[id].use) {
                if (a.durability) {
                    const left=unitWear(a,a.n).map((v,i)=>i<count?v-kinds[id].use:v).filter(v=>v>0);
                    a.durability=left;
                    a.n=left.length;
                    a.condition=left[0];
                    remaining-=count;
                    continue;
                }
                const durability = (a.condition ?? 1) - kinds[id].use;
                if (durability > 0 && a.n === count) a.condition = durability;
                else {
                    a.n -= count;
                    if (durability > 0) worn.push({ ...a, n: count, condition: durability });
                    else if (a.inside?.length) return '请先清空即将损坏的工具。';
                }
            }
            remaining -= count;
        }
        if (remaining && slot && (!useCost(id)||discharge({id,n:1,x:0,y:0,inside:loaded[slot]}))) {
            degradeParts(components[slot],'use');
            condition[slot] = (condition[slot] ?? 1) - kinds[id].use;
            if (condition[slot] <= 0) {
                if (slot === '背包' ? pack.length : s.loaded[slot]?.length) return '请先清空即将损坏的装备。';
                delete gear[slot];
                delete condition[slot];
            }
            remaining--;
        }
        if (remaining) return '缺少工具：' + kinds[id].name;
    }
    function clean(items: Stack[]): Stack[] {
        for (const a of items) if (a.inside) a.inside = clean(a.inside);
        return items.filter((a) => a.n > 0);
    }
    let output = clean(floor);
    let reserve=clean(camp);
    const durability = r.degrade ? Math.min(1, ...used.map((a) => a.condition ?? 1)) : undefined;
    const parts = used
        .flatMap((a) => (r.transfer && a.components ? a.components : [a]))
        .filter((a) => !r.destroyed?.includes(a.id));
    const drops: Stack[] = undo
        ? used[0].components!
        : (r.table ? drawLoot(r.table) : [[r.output, 1] as [string, number]]).map(([id, n]) => ({
              id,
              n,
              x: 0,
              y: 0,
              condition: durability,
              components: r.reverse ? parts : undefined,
          }));
    if (!drops.length) return '未获得产物。';
    if(!undo && r.identify)markIdentified(drops);
    const returned=undo?used[0].inside??[]:[];
    for (const item of [...worn, ...drops,...returned]) {
        if (item.id === '97.0' || item.id === '97.1') {
            fire = Math.max(fire, item.id === '97.0' ? 2.5 : 1 / 12);
        } else {
            // insert may partially merge before reporting failure.
            const next=structuredClone(output);
            if(insert(next,item.id,item.n,false,undefined,undefined,item))output=next;
            else {
                const target=shelter(s);
                if(!site && !reserve.length)reserve=structuredClone(target.site.items);
                if(!insert(reserve,item.id,item.n,target.size,undefined,undefined,item))
                    return '地面和营地空间不足，请先整理。';
            }
        }
    }
    s.ground[key] = output;
    s.pack = clean(pack);
    if(site || reserve.length)(site??shelter(s).site).items=reserve;
    for(const slot of Object.keys(loaded))loaded[slot]=clean(loaded[slot]);
    s.loaded=loaded;
    s.components=components;
    for (const slot of Object.keys(s.gear)) if (!gear[slot]) { delete s.components[slot]; delete s.loaded[slot];delete s.identifiedGear[slot]; }
    s.gear = gear;
    s.condition = condition;
    if (fire) s.fires[key] = fire;
    else delete s.fires[key];
    s.ap = Math.round((s.ap - r.cost) * 10000) / 10000;
    if (r.id && !undo) learnRecipe(s,r.id);
    s.message = '制作完成：' + drops.map((a) => kinds[a.id].name + ' ×' + a.n).join('、');
}
