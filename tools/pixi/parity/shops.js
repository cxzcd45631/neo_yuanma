import samples from './shops.json';
import {freshWorld,ground,equip,advance,hourlyEquipmentAndWeather} from '../exploration';
import {price,inventoryAt,shopAt,trade} from '../economy';
import {applyCondition,enterPlace,placeChoices} from '../places';
import {craft} from '../crafting';

export function checkShops(check) {
    const item=(id,n=1)=>({id,n,x:0,y:0});
    const market=(x=57,y=194)=>Object.assign(freshWorld(),{x,y});
    for (const [name,value] of Object.entries(samples)) {
        const [key,id]=name.split('/');
        if (key==='price') {
            const a=item(id);
            check(name,[price(a),price({...a,condition:0.625}),price({...a,condition:0.625,identified:true})],value);
        }
        if (key==='shop') {
            const [x,y,mode,table,count]=value;
            const world=market(x,y),shop=shopAt(world);
            check(name,[shop.id,shop.buys?1:2,+shop.table,inventoryAt(world,()=>0.3).length>0],
                [+id,mode,table,count>0]);
        }
    }
    const s=market();
    inventoryAt(s).length=0;
    const bag={...item('5.0'),condition:0.5,inside:[item('4.2')]};
    ground(s).push(bag);
    const history=[price(bag)];
    trade(s,false,'地面',bag,1);
    history.push(s.plot.money);
    const sold=inventoryAt(s)[0];
    s.plot.money=1;
    history.push(!!trade(s,true,'地面',sold,1),s.plot.money);
    s.plot.money=20;
    history.push(!trade(s,true,'地面',sold,1),s.plot.money);
    check('trade',history,samples.trade);
    check('trade/preserved',[ground(s)[0].condition,ground(s)[0].inside[0].id],[0.5,'4.2']);
    const rag=item('4.2',3);
    inventoryAt(s).push(rag);
    trade(s,true,'背包',rag,2);
    check('trade/split',[rag.n,s.pack[0].n,s.plot.money],[1,2,6]);
    const saved=JSON.parse(JSON.stringify(s));
    saved.turn=18;
    check('trade/same-day',inventoryAt(saved)[0].n,1);
    saved.turn=19;
    check('trade/midnight',inventoryAt(saved,()=>0.3).length>1,true);
    check('trade/stale',!!trade(saved,true,'背包',rag,1),true);
    const full=market();
    full.plot.money=60;
    const car=item('3.0');
    inventoryAt(full).push(car);
    check('trade/no-space',[!!trade(full,true,'背包',car,1),full.plot.money,inventoryAt(full).includes(car)],[true,60,true]);
    check('trade/craft',craft(s,{},[],[]),'商店中不能制造。');
    // Serialize between owners, then cross midnight while the vehicle is impounded.
    let trip=market();
    trip.turn=18;
    trip.plot.money=10000;
    inventoryAt(trip).length=0;
    const cargoCart={...item('3.0'),inside:[{...item('86.8',3),condition:0.75}]};
    ground(trip).push(cargoCart);
    check('cargo/sell',!trade(trip,false,'地面',cargoCart,1),true);
    trip=JSON.parse(JSON.stringify(trip));
    const listing=inventoryAt(trip)[0];
    check('cargo/buy',!trade(trip,true,'地面',listing,1),true);
    check('cargo/replay',[!!trade(trip,true,'地面',listing,1),ground(trip).length,inventoryAt(trip).length],
        [true,1,0]);
    check('cargo/equip',equip(trip,ground(trip)[0]),true);
    applyCondition(trip,811);
    check('cargo/seized',[trip.locker.length,ground(trip).length,!!trip.loaded['载具']],[1,0,false]);
    advance(trip,'wait');
    trip=JSON.parse(JSON.stringify(trip));
    inventoryAt(trip,()=>0.3);
    applyCondition(trip,654);
    applyCondition(trip,654);
    const returned=ground(trip)[0];
    check('cargo/returned',[trip.turn,trip.locker.length,ground(trip).length,returned?.id,
        returned?.inside?.length,returned?.inside?.[0].n,returned?.inside?.[0].condition],
        [19,0,1,'3.0',1,3,0.75]);
    const d=market(57,191);
    enterPlace(d,1227);
    enterPlace(d,1241);
    const stock=inventoryAt(d);
    check('trade/convenience',[shopAt(d).id,stock.length>0,ground(d).some(a=>a.id==='101.2')],[2,true,false]);
    d.pack.push(item('4.2'));
    check('trade/refuse-sale',[!!trade(d,false,'背包',d.pack[0],1),d.plot.money,d.pack.length],[true,0,1]);
    applyCondition(d,311);
    check('trade/story-money',d.plot.money,100);
    const atn=market(26,104);
    enterPlace(atn,1518);
    check('trade/atn',[shopAt(atn).id,inventoryAt(atn).length>0,placeChoices(atn,1518,[])[0]?.target],[3,true,1500]);
    const pill=item('55.4');
    const meds=market();
    inventoryAt(meds).length=0;
    meds.pack.push(pill);
    trade(meds,false,'背包',pill,1);
    const soldPill=inventoryAt(meds)[0];
    check('trade/pill',[meds.plot.money,!!soldPill.identified,price(soldPill)],samples.pill);
    const phone={...item('8.12'),inside:[item('35.2')]};
    check('trade/device',[price(phone),price(phone,1,true)],samples.device);
    const cart=market();
    cart.gear['载具']='3.0';
    cart.loaded['载具']=[item('4.2')];
    inventoryAt(cart).length=0;
    trade(cart,false,'载具',cart.loaded['载具'][0],1);
    trade(cart,true,'载具',inventoryAt(cart)[0],1);
    check('trade/cart',[cart.loaded['载具'][0].id,cart.plot.money],['4.2',0]);
    const expiring={...item('101.6'),condition:0.00001};
    inventoryAt(cart).push(expiring);
    hourlyEquipmentAndWeather(cart,[]);
    check('trade/decay',inventoryAt(cart)[0].id,'101.8');
    const partial=market();
    const rags=item('4.2',2);
    inventoryAt(partial).length=0;
    inventoryAt(partial).push(rags);
    partial.plot.money=10;
    partial.ground['57,194']=Array.from({length:580},(_,i)=>({...item('86.8'),x:i%20,y:Math.floor(i/20)}));
    const before=JSON.stringify(partial);
    const rejected=trade(partial,true,'地面',rags,2);
    check('trade/full',[!!rejected,JSON.stringify(partial)===before],[true,true]);
}
