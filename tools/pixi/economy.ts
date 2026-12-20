import {ground, location, insert, moveStack, kinds, packSize, fitsPack, type Stack, type World} from './exploration';
import {unitWear} from './exploration';
import {generateFinds, accepts, capacity, equipped, softwareVisible} from './devices';

type Row=Record<string,string>;
type Shop={id:number;name:string;buys:boolean;table:string;event:number};
export type Inventory={day:number;items:Stack[]};
export type Destination='背包'|'地面'|'载具';
const shops=new Map<string,Shop>();
const alternate=new Map<string,number>();

export function initEconomy(rows:Row[],types:Row[]) {
    shops.clear();
    alternate.clear();
    const names=['','底特律垃圾市场','喜士多便利店','部落交易所'];
    for (const row of rows) if (+row.id) {
        const id=+row.id;
        shops.set(row.nX+','+row.nY,{id,name:names[id],buys:row.bBuys==='1',
            table:row.nRestockTreasureID,event:[0,2262,1241,1518][id]});
    }
    for (const r of types) if (r.strDescAlt)
        alternate.set(r.nGroupID+'.'+r.nSubgroupID,Number(r.fMonetaryValueAlt));
}
export function shopAt(s:World) { return shops.get(location(s)); }
export function isMarket(x:number,y:number) {return shops.has(x+','+y);}

// ItemInstance.GetTotalValue includes contents and stacked units, not crafting history.
export function price(a:Stack,n=a.n,buy=false):number {
    const unit=(a.identified ? alternate.get(a.id) : undefined) ?? kinds[a.id].value;
    const durability=Number.isFinite(a.condition) ? a.condition! : 1;
    // On purchase the merchant includes hidden software on the device itself.
    const visible=buy || softwareVisible(a);
    return unit*(a.durability ? unitWear(a,n).reduce((v,w)=>v+w,0) : durability*n)+(a.inside ?? []).reduce((sum,b)=>
        !visible && /^(35|36)\./.test(b.id) ? sum : sum+price(b),0);
}

// Keep merchandise out of the player's ground inventory, including during story events.
export function restock(s:World,roll=Math.random){
    if(s.plot.flags[807]===-1 || s.plot.flags[807]>s.turn) return;
    for(const shop of shops.values()) {
        const items:Stack[]=[];
        for(const a of generateFinds(shop.table,roll)) insert(items,a.id,a.n,false,undefined,undefined,a);
        s.shops[shop.id]={day:Math.floor((s.turn+5)/24),items};
    }
    s.plot.flags[807]=s.turn+2;
}
export function inventoryAt(s:World,roll=Math.random) {
    const shop=shopAt(s);
    if (!shop) return;
    const day=Math.floor((s.turn+5)/24);
    const existing=s.shops[shop.id];
    if (existing && (existing.day===day || s.plot.flags[807]===-1 || s.plot.flags[807]>s.turn)) return existing.items;
    const items:Stack[]=[];
    for (const a of generateFinds(shop.table,roll))
        insert(items,a.id,a.n,false,undefined,undefined,a);
    s.shops[shop.id]={day,items};
    return items;
}
export function shopEvent(s:World,event:number,items:Stack[]) {
    const shop=shopAt(s);
    if (shop?.id!==2) return false;
    if (event===1227) delete s.shops[shop.id];
    if (event!==shop.event) return false;
    const list=inventoryAt(s)!;
    list.length=0;
    for (const a of items) insert(list,a.id,a.n,false,undefined,undefined,a);
    return true;
}
export function personal(s:World,dest:Destination) {
    if (dest==='载具') return s.gear['载具'] ? (s.loaded['载具'] ??= []) : undefined;
    return dest==='背包' ? s.pack : ground(s);
}
export function trade(s:World,buy:boolean,dest:Destination,a:Stack,n:number) {
    const shop=shopAt(s),stock=inventoryAt(s),own=personal(s,dest);
    if (!shop || !stock || !own) return '交易地点或容器不可用。';
    if (!buy && !shop.buys) return '本店只出售商品。';
    const [from,to]=buy?[stock,own]:[own,stock];
    if (!from.includes(a) || !Number.isInteger(n) || n<1 || n>a.n ||
        (n!==a.n && (a.inside?.length || a.components?.length))) return '商品或数量已变化，请重新选择。';
    const amount=price(a,n,buy);
    if (!Number.isFinite(amount) || amount<0) return '价格无效。';
    if (buy && amount>s.plot.money+1e-9) return '现金不足。';
    if (buy && dest==='背包' && !fitsPack(s,a)) return '背包装不下，可改放地面。';
    const vehicle=buy && dest==='载具' ? equipped(s,'载具') : undefined;
    if (vehicle && !accepts(vehicle,a)) return '载具不能装入此物。';
    const size=vehicle ? capacity(vehicle) : buy && dest==='背包' ? packSize(s) : false;
    if (size===undefined || !moveStack(a,from,to,size,undefined,undefined,n))
        return '空间不足，交易已取消。';
    s.plot.money=Math.max(0,s.plot.money+(buy ? -amount : amount));
    s.message=(buy?'买入':'售出')+' '+kinds[a.id].name+' ×'+n+' · $'+amount.toFixed(2);
}
