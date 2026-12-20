import {syncTerrain,statusRows} from './places';
import {distance as mapDistance,profile as actorProfile,moveRows} from './actors';
import {generalUse,soundKey,itemCue,useItem,useResource} from './use';
import {autoRecipe,surroundings} from './crafting';
import { shopAt, inventoryAt, personal, price, trade, isMarket, type Destination } from './economy';
import { leadership, standing, friendly, affiliation } from './actors.ts';
import { trait, exertion, reserveLimit, skillFlags } from './traits';
import { applyCondition, travelPlotActors, unlockDevice, eventPrice, talkTo, nextPlace, startingRecipes, seedPlot, beginPlace, reentry, placeChoices, resolvePlace, enterPlace, collectPlotLoot, pendingPlotLoot, expirePlotConditions, dmcChoices } from './places';
import { needStage, loadLimit, sleepQuality } from './needs';
import { soundtrack } from './soundtrack';
import { markCamp, selectCamp, campStats, transferCamp, wakeReason } from './camp';
import { accepts, lidTarget, softwareVisible, fileDetails, digitalFile, sendFile, minimumLight, identifyFinds, itemName, navigation, equipped, flashlightMode, capacity, checkPower, powerInfo, prepareTester, storeInside, switchTarget, toggle as toggleDevice, useCost } from './devices';
import { matchingYields, toolStock, stock, productList, reverseRecipe } from './crafting';
import { cooking, consume } from './provisions';
import { disabledLimb, injure, pain, remedies, treat, slots as woundSlots, bone, fracture, unconscious, painStage } from './medicine';
import { sky, thermalState } from './climate';
import { species, visibility, canDetect, inspect, movementCost, fieldAction, takeStep, refreshPopulation, populate, patrol, escapeTile, key } from './tracking';
import { extractProjectile, engageGroup, switchOpponent, encounter as startFight, moves, activeMode, attackOptions, cycleAttack, cycleShot, threatOf, rangedMode, npcShot, skirmish, foeAttack, resolve, ambushRange } from './combat';
import {
    tendFire, cook, butcher,
    sites, openLockedSearch, searchToolApplies, refreshVisibleSearch,
    searchResultText, searchStats,
    characterLayers, mapActivity, terrainCost, terrainCode, tileLight, limitDarkTravel, searchText,
    slotsByItem, packSize, fitsPack,
    equip,
    removeGear, unloadWeapon,
    footprint, swapHands, advance, emptyContainer, consumeUnits, leaveLoot,
    type Activity,
    campOptions, exploreLab,
    shelter,
    location as tileKey,
    book,
    planRecipe,
    craft,
    quantity,
    freshWorld,
    nearby,
    passable,
    search,
    kinds,
    weight,
    ground,
    sortGrid,
    type Stack, type World,
    startingWorld,
    transferItem,
    burden,
    mass,
    insert,
} from './exploration';
import {searchProperties} from './exploration';
import {overlay,align,fly,enqueue,scrollLog} from './overlay';
import type { Sprite } from 'pixi.js';
import { app, draw, load, type Frame, type Draw } from './engine';
import { input, bind, clearInput, type Actions } from './input';
import { items, encounters, initData, blocked, points, randomSkills, choices, match } from './story';

declare const LAYOUTS: Record<string, Frame>;
const panels: Record<string, string> = {
    main_hexmap: 'map2',
    main_map: 'minimap',
    main_cond: 'body',
    inv_menu_items: 'bag',
    inv_menu_camp: 'camp',
    inv_menu_vehicle: 'vehicle',
    inv_menu_skills: 'traits',
    inv_menu_craft: 'craft',
};
const shortcuts: Record<string, string> = {
    q: 'bag',
    x: 'craft',
    r: 'camp',
    v: 'vehicle',
    c: 'body',
    m: 'minimap',
    t: 'traits',
    Tab: 'map2',
};
const slots = LAYOUTS.new2.elements.filter((e) => e.image?.match(/^x2_Itm(Skill|Flaw)/));
const roster = new Map<string, Draw>();
const screen = document.querySelector('output')!;
const dialog = document.querySelector('dialog')!;
const craftLab = new URLSearchParams(location.search).get('craftLab') === '1';
const samples = new Map<string, string[]>();
const saveKey = craftLab ? 'neo.craft.lab.v1' : 'neo.story.v1',
    preferences = 'neo.options.v1';
const defaults = {
    size: 'auto',
    filter: false,
    stretch: false,
    mute: false,
    autosave: true,
    levels: [100, 100, 100, 60],
};
const score=soundtrack();
const music = new Audio('../../assets/sounds/148_cueTitleMusic_cueTitleMusic.mp3');
const sound = new Audio(
    '../../assets/sounds/93_NEOScavengerSounds_cuePickup_NEOScavengerSounds_cuePickup.mp3',
);
music.loop = true;
const sounds={
    cloth:new Audio('../../assets/sounds/124_NEOScavengerSounds_cueCloth_NEOScavengerSounds_cueCloth.mp3'),
    paper:new Audio('../../assets/sounds/115_NEOScavengerSounds_cueNewsPaperPutDown_NEOScavengerSounds_cueNewsPaperPutDown.mp3'),
    metal:new Audio('../../assets/sounds/118_NEOScavengerSounds_cueMetalSaucePanPickUp_NEOScavengerSounds_cueMetalSaucePanPickUp.mp3'),
    plastic:new Audio('../../assets/sounds/123_NEOScavengerSounds_cuePlasticPutdown7_NEOScavengerSounds_cuePlasticPutdown7.mp3'),
    walk:new Audio('../../assets/sounds/44_NEOScavengerSounds_cueFootstepsDirt_NEOScavengerSounds_cueFootstepsDirt.mp3'),
    eat:new Audio('../../assets/sounds/31_NEOScavengerSounds_cueSequenceSaltineCrackersEatingTrim01_NEOScavengerSounds_cueSequenceSaltineCrackersEatingTrim01.mp3'),
    hit:new Audio('../../assets/sounds/128_NEOScavengerSounds_cueMetalClangHit2_NEOScavengerSounds_cueMetalClangHit2.mp3'),
    shot:new Audio('../../assets/sounds/54_NEOScavengerSounds_cueArrowStickDropOrBowEmptyOut_NEOScavengerSounds_cueArrowStickDropOrBowEmptyOut.mp3'),
    rain:new Audio('../../assets/sounds/149_loopRainLight_loopRainLight.mp3'),
    night:new Audio('../../assets/sounds/150_loopCrickets_loopCrickets.mp3'),
    city:new Audio('../../assets/sounds/151_loopCityAmbient01_loopCityAmbient01.mp3'),
    day:new Audio('../../assets/sounds/152_loopWildernessBirds_loopWildernessBirds.mp3'),
};
for (const clip of [sounds.rain,sounds.night,sounds.city,sounds.day]) clip.loop=true;
function cue(id:keyof typeof sounds) {
    const clip=sounds[id];
    if (!clip.volume) return;
    clip.currentTime=0;
    clip.play().catch(()=>{});
}
declare const ITEM_SOUNDS:Record<string,string>;
const itemAudio=new Map<string,HTMLAudioElement>();
function playItem(id:string,index:number) {
    const path=ITEM_SOUNDS[soundKey(id,index)??''];
    if (!path) return cue(itemCue(id,index));
    if (!sound.volume) return;
    const clip=itemAudio.get(path)??new Audio('../../assets/sounds/'+path);
    itemAudio.set(path,clip);
    clip.volume=sound.volume*0.7;clip.currentTime=0;
    clip.play().catch(()=>cue(itemCue(id,index)));
}
function read(key: string) {
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
        return null;
    }
}
let settings: typeof defaults = { ...structuredClone(defaults), ...read(preferences) };
function fresh() {
    return {
        scene: 'new2',
        world: startingWorld(),
        skills: [] as string[],
        event: 2,
        selected: [] as string[],
        visited: [] as number[],
    };
}
let game = fresh(),
    scene = 'menu2',
    returnTo = 'menu2',
    warned = false,
    busy = true;
let actions: Actions;
let frame: Frame;
let timer = 0,
    revision = 0;
function recordMessage(message:string) {
    if (!message || !game?.world?.plot) return;
    const history=game.world.plot.messages??=[];
    const category=scene==='battle'?'战斗':scene==='cryo'?'剧情':scene==='body'?'医疗':scene==='craft'?'合成':scene==='bag'?'物品':'探索';
    const line='['+category+'] '+game.world.turn+' · '+message;
    if (history[history.length-1]!==line) {history.push(line);if(scene==='map2')enqueue(message,game.world);}
    if (history.length>150) history.shift();
}
function notify(message: string) {
    recordMessage(message);
    clearTimeout(timer);
    screen.textContent = message;
    timer = window.setTimeout(() => (screen.textContent = ''), 4200);
}
function modal(text: string, ok?: () => void) {
    const body=dialog.querySelector('p')!;
    body.style.maxHeight='60vh';body.style.overflowY='auto';
    body.textContent=text;body.scrollTop=0;
    dialog.querySelectorAll('button')[1].hidden = !ok;
    dialog.returnValue = '';
    dialog.onclose = () => {
        if (dialog.returnValue === 'ok') ok?.();
    };
    dialog.showModal();
}
function store(key: string, value: unknown) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        notify('无法写入浏览器存储，请检查权限。');
        return false;
    }
}
function save(manual = false) {
    if(game.world.health<=0)return false;
    return store(manual ? saveKey + '.manual' : saveKey, {...game,savedAt:Date.now()});
}
function resume(manual = false) {
    const data = read(manual ? saveKey + '.manual' : saveKey);
    if (manual && !data) return notify('尚无手动存档。');
    if (!data) return notify('尚无存档，请先开始新的故事。');
    if (
        ![
            'forest',
            'forestPrep',
            'forestResult',
            'battle',
            'new2',
            'cryo',
            ...Object.values(panels),
        ].includes(data.scene) ||
        !Array.isArray(data.skills) ||
        !data.skills.every((id: string) => roster.has(id) || (data.scene !== 'new2' && skillFlags.has(id))) ||
        !Array.isArray(data.visited) ||
        !Array.isArray(data.selected) ||
        !data.selected.every((id: string) => items.has(id) || (data.world?.plot?.active && kinds[id])) ||
        !encounters.has(data.event)
    )
        return notify('存档格式无效。');
    if (data.world && !data.world.condition)
        data.world.gear = { ...freshWorld().gear, ...data.world.gear };
    if (data.world?.plot?.ending) return endingScreen(data.world);
    const legacy = data.world;
    data.world = { ...freshWorld(), ...legacy };
    if (legacy?.poisonLate && legacy.abdominalPain == null) data.world.abdominalPain = legacy.poisonLate;
    if (!legacy?.wounds && data.visited.includes(12) && !(legacy?.recovery >= 6)) {
        injure(data.world, '胸部');
        const chest = data.world.wounds[0];
        chest.dressed = !!legacy?.bandaged;
        chest.cut *= 1 - (legacy?.recovery ?? 0) / 6;
    }
    for (const actor of [...data.world.dogs,...data.world.roamers]) actor.embedded ??= [];
    for (const w of data.world.wounds) {
        w.embedded ??= [];
        if (w.cut !== undefined) continue;
        w.cut = Math.max(0.01, 0.1 * (1 - w.healing / 6));
        w.bleed = w.cut;
        w.infection = Math.min(1, w.infection / 12);
    }
    if (legacy && legacy.precipChance === undefined) {
        // Earlier saves used 98.11 for safe water. Preserve their intended contents.
        function migrate(items: Stack[]) {
            for (const item of items) {
                if (item.id === '98.11') item.id = '98.1';
                if (item.inside) migrate(item.inside);
            }
        }
        migrate(data.world.pack);
        for (const floor of Object.values(data.world.ground)) migrate(floor as Stack[]);
    }
    if (!data.world.health) return notify('本次冒险已结束，请开始新故事。');
    // The SWF reward timer measures runtime, not hours spent offline.
    if (data.savedAt && legacy?.tensionClock)
        data.world.tensionClock += Math.max(0, Date.now() - data.savedAt);
    if (data.savedAt && legacy?.searchRewardClock)
        data.world.searchRewardClock += Math.max(0, Date.now() - data.savedAt);
    else data.world.searchRewardClock = Date.now();
    if (legacy?.plot) data.world.plot={...freshWorld().plot,...legacy.plot};
    if (!legacy?.plot && !['new2','cryo'].includes(data.scene)) seedPlot(data.world,data.skills,data.visited);
    if (legacy?.plot) {
        if (!Array.isArray(legacy.knownRecipes)) { data.world.knownRecipes=[]; startingRecipes(data.world,data.skills); }
        for (const skill of data.skills) for (const flag of skillFlags.get(skill) ?? [])
            data.world.plot.flags[flag] ??= -1;
        data.world.reserve = Math.min(data.world.reserve,reserveLimit(data.world,burden(data.world)));
        if (!data.world.reserve || data.world.gear['载具']) data.world.running = false;
    }
    game = data;
    warned = false;
    go(game.scene);
}
function resize() {
    app.ticker.maxFPS = settings.levels[3];
    const canvas = app.canvas;
    const scale = Math.min(
        innerWidth / 1360,
        innerHeight / 768,
        settings.size === 'auto' ? Infinity : Number(settings.size) / 1360,
    );
    canvas.style.width = (settings.stretch ? innerWidth : 1360 * scale) + 'px';
    canvas.style.height = (settings.stretch ? innerHeight : 768 * scale) + 'px';
    canvas.style.objectFit = 'fill';
    canvas.style.imageRendering = settings.filter ? 'auto' : 'pixelated';
}
const fades=new WeakMap<HTMLAudioElement,number>();
function ambient(clip:HTMLAudioElement,level:number){
    const old=fades.get(clip);
    if(old!==undefined)cancelAnimationFrame(old);
    if(!level && clip.paused)return;
    if(clip.paused){clip.volume=0;clip.play().catch(()=>{});}
    const from=clip.volume,start=performance.now();
    function step(now:number){
        const t=Math.max(0,Math.min(1,(now-start)/600));
        clip.volume=from+(level-from)*t;
        if(t<1)fades.set(clip,requestAnimationFrame(step));
        else if(!level)clip.pause();
    }
    fades.set(clip,requestAnimationFrame(step));
}
function audio() {
    const [master, bgm, fx] = settings.levels;
    sound.volume = settings.mute ? 0 : (master * fx) / 10000;
    music.volume = settings.mute ? 0 : (master * bgm) / 10000;
    if (music.volume && ['menu2', 'options', 'pause'].includes(scene)) music.play().catch(() => {});
    else music.pause();
    const s=game.world;
    const hour=sky(s).hour;
    const track=['menu2','pause','options','new2','cryo'].includes(scene) ? '' :
        terrainCode(s)===20 ? 'city' :
        hour<6 || hour>=20 ? 'night' : 'day';
    score(track?terrainCode(s)===20?'city':'wild':'off',music.volume);
    for (const [key,clip] of Object.entries(sounds)) {
        if(!clip.loop){clip.volume=sound.volume*0.7;continue;}
        const active=key===track || (key==='rain' && track && s.cloud===2);
        ambient(clip,active?sound.volume*0.28:0);
    }
}
function syncSearch() {
    if (craftLab || ['new2','cryo','menu2','options','pause'].includes(scene)) return;
    const s = game.world;
    syncTerrain(s);
    refreshVisibleSearch(s, game.skills);
    if (scene === 'camp') identifyFinds(shelter(s).site.items, game.skills, s.searchConditions);
    identifyFinds([...ground(s), ...s.pack, ...(s.foundDetails ?? [])], game.skills, s.searchConditions);
}
let arranging = false;
let sleepHours = 0;
let wakeTimer = 0,restTimer=0;
function restLoop(){
    const s=game.world;
    if(scene!=='camp'||s.fight||dialog.open||!s.health)return;
    if(busy){restTimer=window.setTimeout(restLoop,200);return;}
    if([...s.dogs,...s.roamers].some(a=>mapDistance(s,a)<=1)) {restTimer=0;return notify('发现附近生物，停止歇息');}
    endTurn('rest');
    if(scene==='camp'&&s.health&&!s.fight) restTimer=window.setTimeout(restLoop,1100);
}
function stopSleep() {
    clearTimeout(wakeTimer);clearTimeout(restTimer);restTimer=0;
    sleepHours = 0;
}
type TradeView={dest:Destination;pages:number[];selected?:{item:Stack;buy:boolean};count:number};
let market:TradeView|undefined;
function openMarket() {
    const s=game.world,stock=inventoryAt(s);
    if (!stock) return;
    identifyFinds([...stock,...s.pack,...ground(s)],game.skills,s.searchConditions);
    market={dest:s.gear['背包']?'背包':'地面',pages:[0,0],count:1};
}
function closeMarket() {
    market=undefined;
    refresh();
}
function shopPanel(view:TradeView) {
    const s=game.world,shop=shopAt(s)!,stock=inventoryAt(s)!;
    const own=personal(s,view.dest)!;
    frame.elements=[];
    const gold=0xffce7b, pale=0xd9e4d6, green=0xa8da85;
    function text(value:string,x:number,y:number,w:number,h:number,size=23,color=pale,bg='') {
        const e=label(value,x,y,w,h,color);
        e.text!.size=size;
        if (bg) e.background=bg;
        return e;
    }
    function button(value:string,x:number,y:number,w:number,run:()=>void,selected=false) {
        const e=text('  '+value,x,y,w,40,23,selected?0x172219:gold,selected?'#b4cf91':'#35463b');
        e.solid=true;
        action(e,value,run);
    }
    const money=(amount:number)=>'$'+amount.toFixed(2);
    text(' ',0,0,1360,768,22,pale,'#191e1c');
    text(shop.name,35,17,530,51,36,gold);
    text('现金  '+money(s.plot.money),556,24,445,46,30,green);
    button('返回',1190,19,130,closeMarket);
    text('商店货架',36,91,300,42,27);
    text(shop.buys?'收购与出售':'只出售',330,94,155,39,22,gold);
    for (const [i,dest] of (['背包','地面','载具'] as const).entries()) {
        if (dest==='载具' && !s.gear['载具']) continue;
        button(dest,888+i*147,85,137,()=>{
            view.dest=dest; view.pages[1]=0; view.selected=undefined; refresh();
        },dest===view.dest);
    }
    for (const [side,list] of [stock,own].entries()) {
        const x=side?888:34,buy=side===0;
        const pages=Math.max(1,Math.ceil(list.length/8));
        const page=view.pages[side]=Math.min(view.pages[side],pages-1);
        if (!list.length) text(buy?'暂无商品':'这里没有物品',x+90,342,345,50,25);
        list.slice(page*8,page*8+8).forEach((a,i)=>{
            const y=142+i*61,k=kinds[a.id];
            const name=itemName(a),selected=view.selected?.item===a;
            const row=text(' ',x,y,438,57,22,pale,selected?'#495c41':i%2?'#252f29':'#2c3630');
            row.solid=true;
            action(row,name+' ×'+a.n+' · 单价 '+money(price(a,1,buy))+powerInfo(a),()=>{
                view.selected={item:a,buy};view.count=1;refresh();
            });
            actions.get(row)!.hover=()=>playItem(a.id,0);
            actions.get(row)!.context=()=>{view.selected={item:a,buy};view.count=a.n;refresh();};
            const scale=48/Math.max(k.w,k.h);
            add(k.image,x+5+(48-k.w*scale)/2,y+5+(48-k.h*scale)/2,k.w*scale,k.h*scale).scaleImage=true;
            text(name.length>10?name.slice(0,9)+'…':name,x+61,y+2,245,31,22);
            text('×'+a.n+'   '+Math.round(100*(a.condition??1))+'%',x+61,y+31,235,26,18,0xabbba9);
            text(money(price(a,1,buy)),x+302,y+14,136,37,21,gold);
        });
        button('上一页',x,641,127,()=>{view.pages[side]=(page+pages-1)%pages;refresh();});
        text((page+1)+' / '+pages,x+176,645,140,36);
        button('下一页',x+311,641,127,()=>{view.pages[side]=(page+1)%pages;refresh();});
    }
    text(' ',495,142,370,540,22,pale,'#212924');
    if (view.selected) {
        const {item,buy}=view.selected;
        const cost=price(item,view.count,buy);
        text(buy?'买入 → '+view.dest:'← 售出',521,166,327,45,29,gold);
        text(itemName(item),521,222,316,84,25);
        const contents=item.inside?.map(a=>itemName(a)+' ×'+a.n).join('、');
        text(contents?'含 '+contents.slice(0,29):'耐久 '+Math.round(100*(item.condition??1))+'%',521,306,318,83,20);
        const set=(n:number)=>{view.count=Math.max(1,Math.min(n,item.n));refresh();};
        button('−',519,405,58,()=>set(view.count-1));
        text(String(view.count),596,410,86,34);
        button('+',662,405,58,()=>set(view.count+1));
        button('全部',734,405,105,()=>set(item.n));
        text('合计  '+money(cost),522,473,315,42,28,gold);
        text('交易后  '+money(s.plot.money+(buy?-cost:cost)),522,523,323,42,22,green);
        button(buy?'确认购买':'确认出售',520,598,316,()=>{
            const error=trade(s,buy,view.dest,item,view.count);
            if (error) return notify(error);
            view.selected=undefined;
            changed();
        },true);
    } else {
        text('选择物品',525,207,315,51,31,gold);
        text('左侧查看商品，右侧选择自己的物品和收货位置。\n\n价格已计入耐久和容器内的物品。',525,285,304,294,23);
    }
    text(s.message || '选择物品后确认交易。按 Esc 返回。',35,711,1270,45,22,0xbacbb4);
}

function go(id: string) {
    cityOpen=false;
    if(id==='menu2')for(const camera of cameras)camera.x=camera.y=0;
    if (id!=='bag') {takeMode=false;heldMode='';}
    if (id!=='craft') {preferred=craftFrom=undefined;sourceList=undefined;}
    recordMessage(game.world?.message);
    if (id==='battle') engageGroup(game.world);
    market=undefined;
    const store=shopAt(game.world);
    if (store && ((id==='cryo' && store.event===game.event && game.world.plot.active) || (id==='bag' && store.buys))) openMarket();
    cargoSlot = '载具';
    arranging = false;
    stopSleep();
    openBag = undefined;
    if (id === 'craft') {
        quickPage=0;
        chosen = [];
        recipeIndex = -1;
        recipeTab = false;
        recipePage = category = materialPage = 0;
        filter = '';
    }
    scene = id;
    if (!['menu2', 'pause', 'options'].includes(id)) {
        game.scene = id;
        syncSearch();
        if (settings.autosave) save();
    }
    audio();
    refresh();
}
function changed(continuing = false) {
    recordMessage(game.world.message);
    audio();
    if (!continuing) stopSleep();
    syncSearch();
    if (scene === 'bag') {
        checkPower(game.world.pack);
        checkPower(ground(game.world));
    }
    if (settings.autosave) save();
    refresh();
}
function leave() {
    if (scene === 'options') return go(returnTo);
    if (scene === 'pause') return go(game.scene);
    if (scene === 'menu2') return;
    if (!['battle', 'new2', 'cryo', 'map2'].includes(scene)) go('map2');
    else go('pause');
}
function openPanel(id: string) {
    go(scene === id ? 'map2' : id);
}
function transferCount(a: Stack, shift: boolean, ctrl: boolean) {
    return ctrl ? (shift ? Math.ceil(a.n/2) : 1) : a.n;
}
function splitHint(a: Stack) {
    return a.n > 1 ? ' · Ctrl 转移一个，Ctrl+Shift 转移一半' : '';
}
function action(
    e: Draw,
    tip: string,
    run: (shift: boolean, ctrl: boolean) => void,
    drop?: (x: number, y: number, rotation:number) => void,
) {
    actions.set(e, { tip, run, drop });
}
function add(image: string | null, x: number, y: number, width: number, height: number): Draw {
    const e: Draw = {
        image,
        x,
        y,
        width,
        height,
        order: frame.elements.length,
        screen: [1, 0, 0, 1, x, y],
        camera: 0,
        alpha: 1,
        frame: 0,
    };
    frame.elements.push(e);
    return e;
}
function label(value: string, x: number, y: number, w: number, h: number, color = 0xffffff) {
    const e = add(null, x, y, w, h);
    e.text = { font: 'pixelmid', size: 32, color, align: 'left', value };
    return e;
}
function option(key: string, e: Draw) {
    const on = (v: boolean) => {
        e.image = e.image!.replace(/_(off|on)\.png$/, v ? '_on.png' : '_off.png');
    };
    function update() {
        store(preferences, settings);
        resize();
        audio();
        refresh();
    }
    if (['auto', '800', '1024', '1360'].includes(key)) {
        on(settings.size === key);
        action(e, '画面宽度 · ' + (key === 'auto' ? '自动适应' : key), () => {
            settings.size = key;
            settings.stretch = false;
            update();
        });
    } else if (key === 'mute' || key === 'filter' || key === 'stretch' || key === 'autosave') {
        on(settings[key]);
        const names = { mute: '静音', filter: '缩放平滑', stretch: '拉伸至窗口', autosave: '自动保存' };
        action(e, names[key] + (settings[key] ? ' · 已开启' : ' · 已关闭'), () => {
            settings[key] = !settings[key];
            update();
        });
    } else if (key === 'fullscreen') {
        on(!!document.fullscreenElement);
        action(e, '切换全屏', async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            } catch {
                notify('当前浏览器无法切换全屏。');
            }
        });
    } else if (key === 'reset')
        action(e, '恢复默认设置', () => {
            settings = structuredClone(defaults);
            update();
        });
    else if (key === 'craft_next' || key === 'craft_prev') {
        const i = [72, 124, 176, 332].indexOf(e.y);
        const delta = key === 'craft_next' ? 1 : -1;
        action(
            e,
            (delta > 0 ? '提高' : '降低') + ['游戏音量', '音乐音量', '音效音量', '帧率上限'][i],
            () => {
                settings.levels[i] = Math.max(
                    i === 3 ? 15 : 0,
                    Math.min(i === 3 ? 60 : 100, settings.levels[i] + delta * (i === 3 ? 15 : 10)),
                );
                update();
            },
        );
    }
}
function controls() {
    for (const e of frame.elements) {
        if (scene === 'options' && e.text && e.x === 1020) {
            const i = [93, 145, 197, 353].indexOf(e.y);
            e.text.value = String(settings.levels[i]) + (i === 3 ? '' : '%');
        }
        if (!e.image || !e.button) continue;
        const k = e.image.replace(/^(x2_)?btn_/, '').replace(/(_on|_off)?\.png$/, '');
        if (k === 'play')
            action(e, '开始新的故事', () => {
                const start = () => {
                    game = fresh();
                    warned = false;
                    go('new2');
                };
                if (read(saveKey) && settings.autosave)
                    modal('新故事将覆盖本浏览器中的存档，继续吗？', start);
                else start();
            });
        else if (k === 'load') action(e, '继续上次的故事 · Shift 点击读取手动存档', resume);
        else if (k === 'options')
            action(e, '设置', () => {
                returnTo = scene;
                go('options');
            });
        else if (k === 'main_help')
            action(e, scene === 'options' ? '返回' : '主菜单', () =>
                go(scene === 'options' ? returnTo : 'pause'),
            );
        else if (k === 'esc_resume') action(e, '回到游戏', () => go(game.scene));
        else if (k === 'esc_save')
            action(e, '保存并返回主菜单 · Shift 点击写入独立手动存档', (shift) => {
                if (save(shift)) go('menu2');
            });
        else if (k === 'esc_exit') action(e, '退出游戏', () => location.assign('./'));
        else if (k === 'instr')
            action(e, '操作指南', () =>
                modal(
                    '点击或拖动天赋和缺陷，确认后进入故事。选择行动，再点确认。\n\n地图快捷键：E 搜寻、空格结束回合、Q 物品、C 身体、R 营地、V 载具、T 天赋、X 制作、M 小地图。Esc 返回。Ctrl 点击物品转移一个，Ctrl+Shift 转移一半。Shift 点击保存或继续可使用独立手动存档。',
                ),
            );
        else if (k === 'credits' || k === 'bbgLink')
            action(e, '制作信息', () =>
                modal('NEO Scavenger · Blue Bottle Games\n汉化整合版 v1.15 · PixiJS 界面移植'),
            );
        else if (k === 'bugs' || k === 'esc_zomboid')
            action(e, '版本信息', () => modal('Pixi 移植测试版 · 支持地图探索、生存、战斗、交易与剧情结局。部分事件和数值仍在校对。'));
        else if (scene === 'options' || k === 'mute') option(k, e);
        else if (scene === 'map2' && ['main_hide','main_hidetracks','main_run','main_spy'].includes(k)) {
            const s = game.world;
            const active = { main_hide: s.hiding, main_run: s.running,
                main_hidetracks: false, main_spy: s.aiming }[k];
            if (active) e.image = e.image.replace('.png', '_on.png');
            const limit = reserveLimit(s,burden(s));
            const hint = k==='main_run' ? '奔跑储备 '+Math.min(limit,s.reserve)+' / '+limit : e.button.tip || k;
            action(e, hint, () => {
                if (k === "main_run") s.reserve = Math.min(limit,s.reserve);
                const error = fieldAction(s, k, game.skills);
                if (error) return notify(error);
                changed();
            });
        }
        else if (k === 'main_wait') action(e, '结束回合（空格）', () => endTurn());
        else if (k === 'main_rest') {
            if (scene==='map2' && !mapActivity(game.world,'rest')) e.alpha=0;
            else action(e,'营地休息',()=>endTurn('rest'));
        }
        else if (panels[k]) action(e, e.button.tip || k, () => openPanel(panels[k]));
        else if (k === 'confirm') action(e, '确认', confirmChoice);
        else if (k === 'random')
            action(e, '随机分配天赋和缺陷', () => {
                game.skills = randomSkills([...roster.keys()]);
                warned = false;
                changed();
            });
        else if (e.button.tip) action(e, e.button.tip, () => notify('此操作需要后续的游戏逻辑。'));
    }
}
function toggle(list: string[], id: string) {
    const index = list.indexOf(id);
    if (index < 0) list.push(id);
    else list.splice(index, 1);
}
function skillGrid() {
    frame.elements = frame.elements.filter((e) => !e.image?.match(/^x2_Itm(Skill|Flaw)/));
    const { used, left } = points(game.skills);
    const total = frame.elements.find((e) => e.text?.value.startsWith('使用:'))?.text;
    if (total) {
        total.value = '使用: ' + used + '\n剩余: ' + left;
        total.color = left < 0 ? 0xff5d37 : 0x00ff00;
    }
    // Story rewards are displayed here but never enter the creation pool.
    const visible = new Map(roster);
    if (scene === 'traits') for (const id of game.skills)
        if (!visible.has(id)) visible.set(id,{...slots[0],image:items.get(id)!.image,width:120,height:40});
    for (const [id, slot] of visible) {
        const picked = game.skills.includes(id),
            flaw = id.startsWith('96.');
        if (!picked && scene === 'traits') continue;
        const i = game.skills.filter((k) => k.startsWith('96.') === flaw).indexOf(id);
        const x = picked ? 872 + (i % 4) * 120 : slot.x;
        const y = picked ? (flaw ? 355 : 32) + Math.floor(i / 4) * 40 : slot.y;
        const e = add(slot.image, x, y, slot.width, slot.height);
        const item = items.get(id)!;
        const disabled = blocked(id, game.skills);
        if (disabled) e.alpha = 0.35;
        const tip =
            item.name + ' · ' + (flaw ? '返还 ' : '消耗 ') + Math.abs(item.points) + ' 点\n' + item.info;
        const change = () => {
            if (scene === 'traits') return;
            if (disabled) return notify('与已选天赋或缺陷冲突，请先移除对应项。');
            toggle(game.skills, id);
            warned = false;
            changed();
        };
        action(e, tip, change, (dx, dy) => {
            const top = flaw ? 355 : picked ? 35 : 32,
                start = picked ? 69 : 872;
            if (dx >= start && dx < start + 480 && dy >= top && dy < top + 240) change();
        });
    }
}
function portrait(s:World,body:HTMLElement){
    const box=document.createElement('div');
    box.style.cssText='position:relative;width:160px;height:124px;margin:auto';
    for(const image of characterLayers(s)){
        const art=document.createElement('img');
        art.src='../../img/'+encodeURIComponent(image);
        art.style.cssText='position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;margin:0';
        box.append(art);
    }
    body.prepend(box);
}
function endingScreen(s: World) {
    music.pause();score('ending',music.volume);
    const ending = encounters.get(s.plot.ending);
    modal('');
    dialog.classList.add('ending');
    const body = dialog.querySelector('p')!;
    if (ending?.image) {
        const art = document.createElement('img');
        art.alt = '';
        art.src = '../../img/' + encodeURIComponent(ending.image);
        body.appendChild(art);
    }
    for (const [tag, value] of [
        ['small', '旅程结束  /  第 ' + (1 + Math.floor((s.turn + 5) / 24)) + ' 天'],
        ['strong', ending?.title || '幸存者'],
        ['span', ending?.description || '你的旅程在这里告一段落。'],
        [
            'small',
            '生存 ' + (s.turn - 1) + ' 小时　探索 ' + s.seen.length + ' 格　现金 $' + s.plot.money.toFixed(2),
        ],
    ]) {
        const line = document.createElement(tag);
        line.textContent = value;
        body.appendChild(line);
    }
    if (s.plot.history?.length) {
        const route=document.createElement('small');
        route.textContent='最近经历 · '+s.plot.history.slice(-6).map(id=>encounters.get(id)?.title).filter(Boolean).join(' → ');
        body.appendChild(route);
    }
    portrait(s,body);
    const states=document.createElement('small');
    states.textContent='状态 · '+statusRows(s,'bDisplayGameOver').map(r=>r.name).join('、');
    body.append(states);
    const report=body.innerText;
    const copy=document.createElement('button');
    copy.textContent='复制结局';
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(report);copy.textContent='已复制'}catch{prompt('复制结局',report)}};
    body.append(copy);
    const close = dialog.querySelector('button:not(p button)')!;
    const original = close.textContent;
    close.textContent = '返回主菜单';
    body.scrollTop = 0;
    dialog.onclose = () => {
        close.textContent = original;
        dialog.classList.remove('ending');audio();
    };
}

function syncPlotEffects() {
    const plot=game.world.plot;
    game.skills=game.skills.filter(id=>!plot.skillsRemoved.includes(id));
    for (const id of plot.skillsAdded) if (!game.skills.includes(id)) game.skills.push(id);
    plot.skillsAdded=[];
    plot.skillsRemoved=[];
    if (plot.ending) {
        game.world.plot.active=false;
        game.scene='map2';
        if (settings.autosave) save();
        go('menu2');
        endingScreen(game.world);
        return;
    }
}
function showPlace(id:number) {
    testCheats();
    syncPlotEffects();
    if (game.world.plot.ending) return;
    game.event=id;
    game.selected=[];
    game.world.message=encounters.get(id)?.title??game.world.message;
    go('cryo');
}
function available() {
    if (game.world.plot.active) return placeChoices(game.world,game.event,game.skills);
    return choices(game.event, game.skills, game.visited);
}
function confirmChoice() {
    if (scene === 'new2') {
        const { left } = points(game.skills);
        if (left < 0) return notify('点数不足，请少选天赋或增加缺陷。');
        if (left && !warned) {
            warned = true;
            return notify('还有 ' + left + ' 点未使用，再次确认将放弃剩余点数。');
        }
        go('cryo');
    } else if (scene === 'cryo') {
        const s=game.world;
        if (s.plot.active) {
            const path=resolvePlace(placeChoices(s,game.event,game.skills),game.selected);
            if (!path) return notify('请选择有效的行动或技能组合。');
            if (!enterPlace(s,path.target,path)) return notify(path.target===238 ? '这里没有更多营地空位。' : '请先清空需要交出的容器。');
            game.visited.push(game.event);
            game.selected=[];
            if (path.target!==1) return showPlace(path.target);
            if (!s.health) {
                if (settings.autosave) save();
                go('menu2');
                return showDeath(s,'冒险结束');
            }
            const queued=nextPlace(s);
            if (queued) return showPlace(queued);
            s.message=pendingPlotLoot(s).length ? '地面已满。整理后点击领取剧情物品。' : '离开了'+encounters.get(game.event)!.title;
            return go('map2');
        }
        const path = match(available(), game.selected);
        if (!path) return notify('请选择有效的行动或技能组合。');
        if (game.event === 12) injure(game.world, '胸部');
        game.visited.push(game.event);
        game.selected = [];
        if (path.target === 1) {
            seedPlot(s,game.skills,game.visited);
            go('map2');
        }
        else {
            game.event = path.target;
            go('cryo');
        }
    }
}
// The fixed canvas can clip long paragraphs and wrap large action sets below the grid.
let readEncounter: () => void;
async function encounter() {
    const options: {id:string; title:string; choose:()=>void}[] = [];
    const event = encounters.get(game.event)!;
    add(event.image, 66, 2, 520, 360).scaleImage = true;
    const text=game.event===860 && game.world.plot.diagnostic ? game.world.plot.diagnostic+'\n\n'+event.description : event.description;
    const description = label(text, 593, 1, 767, 358);
    readEncounter = () => {
        modal(text);
        dialog.classList.add('reading');
        dialog.onclose = () => dialog.classList.remove('reading');
        const body = dialog.querySelector('p')!;
        for (const option of options) {
            const button = document.createElement('button');
            button.dataset.item = option.id;
            button.textContent = option.title;
            button.setAttribute('aria-pressed', String(game.selected.includes(option.id)));
            button.onclick = () => {
                dialog.close();
                option.choose();
            };
            body.appendChild(button);
        }
        body.scrollTop = 0;
    };
    description.solid = true;
    action(description, '阅读完整剧情和选项（L）', readEncounter);
    // A few console logs include enough explicit line breaks to fill the panel.
    // Keep all paragraphs visible above the action slots.
    const lines = text.split('\n');
    for (const size of [32, 30, 28, 26, 24, 22, 20]) {
        description.text!.size = size;
        const count = lines.reduce(
            (n, line) => n + Math.max(1, Math.ceil((line.length * size * 0.7) / 763)),
            0,
        );
        if ((count * size * 704) / 1024 <= 354) break;
    }
    if (game.world.plot.active && game.world.plot.money) {
        const balance=label('现金 $'+game.world.plot.money.toFixed(2),987,570,320,34,0xb3d29c);
        balance.text!.size=23;
    }
    if (game.world.plot.active && shopAt(game.world)?.event===game.event) {
        const link=label('  查看商品',985,513,285,42,0xffce7b);
        link.text!.size=24; link.solid=true; link.background='#35463b';
        action(link,'继续交易',()=>{openMarket();refresh();});
    }
    const paths = available();
    const ids = [...new Set(paths.flatMap((p) => p.requires))];
    const chosen = match(paths, game.selected);
    const fee=game.world.plot.active && chosen ? eventPrice(chosen.target) : 0;
    const prompt = chosen
        ? chosen.target === 1
            ? '进入世界地图'
            : encounters.get(chosen.target)!.title+(fee?'  $'+fee.toFixed(2):'')
        : game.world.plot.active ? event.title : '请选择行动';
    label('目前所选的应对行动:\n' + prompt, 977, 363, 383, 116, 0xcccc00);
    const confirm = frame.elements.find((e) => e.image?.startsWith('x2_btn_confirm'))!;
    confirm.y = confirm.screen[5] = prompt.length > 15 ? 477 : 411;
    for (const selected of [false, true]) {
        const left = selected ? 529 : 67;
        let x = left,
            y = 362,
            h = 0;
        for (const id of ids.filter((k) => game.selected.includes(k) === selected)) {
            const item = items.get(id) ?? {...kinds[id],info:''};
            const img = await load(item.image);
            const scale=game.world.plot.active ? Math.min(1, 90/img.width, 90/img.height) : 1;
            const w=Math.round(img.width*scale), height=Math.round(img.height*scale);
            if (x + w > left + 440) {
                x = left;
                y += h;
                h = 0;
            }
            const e = add(item.image, x, y, w, height);
            e.scaleImage=scale!==1;
            x += w;
            h = Math.max(h, height);
            const choose = () => {
                if (
                    !selected &&
                    !paths.some(
                        (p) =>
                            p.requires.includes(id) && game.selected.every((k) => p.requires.includes(k)),
                    )
                )
                    game.selected = [];
                toggle(game.selected, id);
                changed();
            };
            const outcome = paths.find((p) => p.requires.length === 1 && p.requires[0] === id);
            const detail = outcome ? encounters.get(outcome.target)?.title : '';
            options.push({id, title: detail || item.name, choose});
            action(e, [item.name, detail, item.info].filter(Boolean).join('\n'), choose, (dx, dy) => {
                const dest = selected ? 67 : 529;
                if (dx >= dest && dx < dest + 440 && dy >= 362 && dy < 602) choose();
            });
        }
    }
}
function incapacitated() {
    return (scene === 'battle' || scene.startsWith('forest') || Object.values(panels).includes(scene))
        && unconscious(game.world);
}
function waitForRecovery() {
    if (game.world.fight) {
        game.world.fight.choice='wait';
        fightTurn();
    } else {
        if (scene !== 'map2') scene = game.scene = 'map2';
        endTurn();
    }
}
function endTurn(activity: Activity = 'wait', hour = 0) {
    const s = game.world;
    if (activity !== 'wait' && scene !== 'camp') return go('camp');
    if (s.fight) return;
    stopSleep();
    advance(s, activity, game.skills, hour || 1);
    syncPlotEffects();
    if (s.plot.ending) return;
    if (!s.health) {
        if (settings.autosave) save();
        go('menu2');
        showDeath(s,'你在第 ' + s.turn + ' 回合死亡。');
        return;
    }
    travelPlotActors(s);
    refreshPopulation(s,(x,y)=>passable(x,y) && !isMarket(x,y));
    populate(s, (x,y)=>passable(x,y) && !isMarket(x,y));
    const foe = patrol(s, (x,y)=>passable(x,y) && !isMarket(x,y), sky(s).phase === 'Night', game.skills, {
        canShoot: (a,range)=>!!npcShot(a,range),
        clash: (a,b)=>skirmish(s,a,b),
        cost: point => terrainCost({...point,plot:s.plot}),
        threat: threatOf(s) + trait(s,'m_fMorale',game.skills),
        value: item => price(item),
        campSight:site=>campStats(site,s).visibility,
        canCarry:(a,item)=>!searchProperties.get(item.id)?.has('77') && mass(item)+(a.pack??[]).reduce((n,b)=>n+mass(b as Stack),0)<=100,
        deposit: (home, item) => {
            const floor = structuredClone(s.ground[key(home)] ?? []);
            if (!insert(floor, item.id, item.n, false, undefined, undefined, item)) return false;
            s.ground[key(home)] = floor;
            return true;
        },
    });
    if (foe) {
        const kind = 'kind' in foe ? foe.kind : 1;
        const foeName = ('name' in foe && foe.name) ? foe.name : species[kind === 2 ? 2 : 1].name;
        const retreat = escapeTile(s, foe, passable) ?? s;
        s.fight = { ...startFight([retreat.x, retreat.y], kind),
            uid: 'kind' in foe ? foe.uid : undefined,
            home: 'kind' in foe ? key(foe.home) : foe.home, hp: foe.hp ?? 60,
            range: 1, visible: true, last: '伏击',
            name: 'name' in foe ? foe.name : undefined,
            image: 'image' in foe ? foe.image : undefined,
            corpse: 'corpse' in foe ? foe.corpse : undefined };
        s.hiding = s.running = false;
        s.message = foeName + '追上了你，近距离伏击！';
        return go('battle');
    }
    const evening=beginPlace(s,true);
    if (evening) return showPlace(evening);
    if (hour) {
        const reason = wakeReason(s, hour, shelter(s).awareness);
        if (reason) s.message += ' · ' + reason;
        else {
            sleepHours = hour;
            const next = () => {
                if (scene !== 'camp' || s !== game.world || !sleepHours) return;
                if (busy || dialog.open) wakeTimer = window.setTimeout(next, 200);
                else endTurn('sleep', hour + 1);
            };
            wakeTimer = window.setTimeout(next, 1200);
        }
    }
    changed(!!sleepHours);
}
function testCheats() {
    if (!new URLSearchParams(location.search).has('god')) return;
    const s = game.world;
    Object.assign(s, { health: 100, blood: 100, food: 100, water: 100, energy: 100, core: 98.6 });
    if (s.plot.active && !quantity(s, '46.0'))
        insert(s.pack, '46.0', 1, packSize(s)) || insert(ground(s), '46.0', 1, false);
}
function survival() {
    testCheats();
    const s = game.world;
    const { phase, hour, air, weather } = sky(s);
    const status = thermalState(s.core);
    const celsius = (f: number) => ((f - 32) / 1.8).toFixed(1) + '℃';
    const detail = hour + ':00 ' + (s.forecast||weather) + ' ' + celsius(air) + '  体温 ' + celsius(s.core) + (s.searchAllergy ? '  鼻敏感' : '');
    const fire = s.fires[tileKey(s)] ?? 0;
    const skyIcon = frame.elements.find(e => e.image?.startsWith('x2_Sky'));
    if (skyIcon) {
        skyIcon.image='x2_Sky'+(phase==='Night'?'Night':'Day')+'.png';
        if(s.cloud || s.forecast==='局部多云'){
            const cloud=add('x2_SkyCloud.png',1278,0,82,68);
            cloud.alpha=s.cloud?0.9:0.45;action(cloud,detail,()=>notify(detail));
        }
        action(skyIcon, detail, () => notify(detail));
        if (s.cloud === 2) {
            const overlay = add(air <= 32 ? 'x2_SkySnow.png' : 'x2_SkyRain.png', 1278, 0, 82, 68);
            action(overlay, detail, () => notify(detail));
        }
    }
    const loadName = ['轻便', '略重', '沉重', '过重'][burden(s)];
    const hunger = ['饱腹','饥饿','营养不良','饥肠辘辘','饿死'][needStage(s.food)];
    const thirst = ['润泽','口渴','焦渴','脱水','渴死'][needStage(s.water)];
    const tired = ['精神','精神','疲劳','困乏','昏厥'][needStage(s.energy)];
    const bars: Record<number, [number, string, string]> = {
        70: [s.food, hunger, hunger],
        100: [s.water, thirst, thirst],
        160: [Math.max(0, 100 - weight(s) * 100 / loadLimit(s)), loadName, loadName],
        130: [s.energy, tired, tired],
        190: [Math.max(0, 100 - Math.abs(98.6 - s.core) * 5), status, status],
        220: [Math.min(100, Math.max(0, (air - 20) * 1.25)), '温度:', '温度:'],
        250: [Math.max(0, Math.min(s.health, s.blood, 100 - pain(s))), s.blood < 60 ? '失血' : pain(s) ? '疼痛' : '健康', '虚弱'],
    };
    for (const e of frame.elements) {
        if (e.screen[4] !== 0) continue;
        const y = e.screen[5];
        if (e.height === 8 && bars[y]) {
            e.width = Math.max(1, Math.round(bars[y][0] * 0.59));
            if (!bars[y][0]) e.alpha = 0;
        }
        if (e.text && bars[y + 20]) {
            const [value, good, bad] = bars[y + 20];
            e.text.value = value <= 30 ? bad : good;
        }
    }
    if (scene === 'camp' || (scene==='map2' && mapActivity(s,'sleep'))) {
        action(add('btn_main_sleep.png', 0, 270, 63, 20), '睡眠恢复精神', () => endTurn('sleep'));
    }
    if (scene !== 'camp') return;
    const tile = campOptions(s);
    const current = shelter(s);
    const toggle = label(arranging ? '完成布置' : '布置营地', 1010, 4, 167, 38, 0xffcc77);
    toggle.text!.size = 26;
    toggle.solid = true;
    toggle.background = '#343e41';
    action(toggle, '点击左侧物品放入营地，点击营地物品取回地面', () => {
        arranging = !arranging;
        changed();
    });
    for (const e of frame.elements) {
        if (e.order === 74 && e.image) {
            e.image = 'x2_' + current.vImageList;
            e.scaleImage = true;
        }
        if (e.height === 8 && e.screen[4] === 680)
            e.width = Math.max(1, Math.round(59 * (1 + current.fSleepQuality)));
        if (e.height === 8 && e.screen[4] === 760)
            e.width = Math.max(1, Math.round(590 * current.m_fHealPerHourMod));
    }
    const title = label(current.strDesc, 840, 46, 330, 46);
    title.text!.size = 23;
    const info = (c: typeof current) => c.strDesc + ' · ' + c.size.join('×') +
        ' · 物品 ' + c.site.items.length + ' 叠\n睡眠 ' + Math.round(100 * (1 + c.fSleepQuality)) +
        '% · 遮雨 ' + Math.min(100, Math.round(-c.WetTempAdjustMod / 15 * 100)) +
        '% · 警觉 ' + Math.round((0.1 + c.awareness) * 100) + '%';
    action(title, info(current), () => {});
    let y = 110;
    for (const [index, site] of tile.sites.entries()) {
        if (index === tile.selected) continue;
        const c = campStats(site,s);
        const e = add('x2_' + c.vImageList, 1240, y, 60, 60);
        e.scaleImage = e.solid = true;
        action(e, info(c), () => {
            selectCamp(s,index);
            changed();
        });
        y += 85;
    }
    if (arranging) {
        const [w, h] = current.size;
        // Preserve the original camp grid and mask cells outside the site's capacity.
        if (w < 34) label('', 488 + w * 20, 102, (34 - w) * 20, 520).background = '#202425';
        if (h < 26) label('', 488, 102 + h * 20, w * 20, (26 - h) * 20).background = '#202425';
        for (const list of [ground(s), current.site.items]) {
            const floor = list === ground(s);
            for (const item of list) {
                const kind = kinds[item.id];
                const x = (floor ? 65 : 488) + item.x * 20, top = (floor ? 39 : 102) + item.y * 20;
                const icon = add(kind.image,x,top,footprint(item).w*20,footprint(item).h*20);
                icon.turns=item.turns;
                icon.scaleImage = icon.solid = true;
                if (item.n > 1) label(String(item.n), x, top, 40, 22).text!.size = 18;
                action(icon, itemName(item) + (floor ? ' · 放进营地' : ' · 取回地面') + splitHint(item), (shift,ctrl) => {
                    if (!transferCamp(s, current.site, item, transferCount(item,shift,ctrl))) return notify('无法放置，请检查剩余空间。');
                    playItem(item.id,1);
                    changed();
                });
                actions.get(icon)!.hover=()=>playItem(item.id,0);
                actions.get(icon)!.context=()=>itemMenu(s,item,list,icon);
            }
        }
        return;
    }
    if (tileKey(s) === '20,164' && s.returnedToCryo && !s.labDiscovered) {
        const corridor = label('探索走廊', 1000, 110, 164, 38, 0xffcc77);
        corridor.background = '#343e41';
        corridor.text!.size = 26;
        corridor.solid = true;
        action(corridor, '返回冷冻室，前往走廊进行探索', () => {
            stopSleep();
            modal(searchText.get(237) + '\n\n前往走廊进行探索？', () => {
                if (!exploreLab(s)) return notify('这里没有更多营地空位。');
                changed();
                modal(searchText.get(238) + '\n\n' + searchText.get(244));
            });
        });
    }
    const long = label(sleepHours ? '醒来 · ' + sleepHours + ' 小时' : '连续睡眠', 976, 348, 192, 40, 0xffcc77);
    long.text!.size = 26;
    long.background = '#343e41';
    long.solid = true;
    action(long, '逐小时睡眠，点击醒来或离开营地可停止', () => {
        if (sleepHours) {
            s.message = '主动醒来';
            changed();
        } else if (s.energy >= 100) notify('精神充足。');
        else endTurn('sleep', 1);
    });
    label('精神 ' + Math.round(s.energy) + '%   睡眠质量 ' + Math.round(sleepQuality(s,current.fSleepQuality) * 100) +
        '%   营地物品 ' + current.site.items.length + ' 叠', 514, 292, 655, 38).text!.size = 23;
    const tend = (small: boolean) => {
        const error = tendFire(s, small);
        if (error) return notify(error);
        changed();
    };
    const icon = add(fire ? 'x2_ItmCampfireOn.png' : 'x2_ItmCampfireOff.png', 515, 427, 96, 96);
    icon.solid = icon.scaleImage = true;
    const prompt = fire ? (fire < 0.1 ? '添柴 0.15 行动点' : '营火 · 剩余 ' + fire + ' 小时')
        : '生火 0.25 · Shift 点燃小火 0.1';
    const button = label(prompt, 628, 432, 555, 42, 0xffcc77);
    button.solid = true;
    button.background = '#333333';
    action(icon, prompt, tend);
    action(button, prompt, tend);
    label(fire ? (fire < 0.1 ? '加入中型树枝可升为营火' : '可以煮水和烤肉') :
        '打火机 + 树皮细枝，营火另需中型树枝', 628, 482, 560, 45).text!.size = 25;
    const corpse = ground(s).find(a => a.id === '16.1' || a.id === '16.2');
    if (corpse) {
        const row = label((corpse.id === '16.1' ? '分割狗人尸体' : '分割人形尸体') + ' · 1 行动点', 514, 110, 480, 39, 0xffcc77);
        row.solid = true;
        row.background = '#333333';
        action(row, '需要玻璃小刀，陷阱技能可额外获得毛皮大衣', () => {
            const error = butcher(s, game.skills.includes('91.11'));
            if (error) return notify(error);
            changed();
        });
    }
    label(detail + '  遮雨 ' + Math.min(100, Math.round(-current.WetTempAdjustMod / 15 * 100)) + '%', 514, 548, 760, 50);
    const canPrepare = cooking.some(recipe => quantity(s, recipe.ids[0]));
    for (const [i, recipe] of cooking.entries()) {
        if (!canPrepare) break;
        if (i >= 3 && !quantity(s, recipe.ids[0])) continue;
        const ready = (!recipe.tool || (fire && quantity(s, recipe.tool))) && s.ap >= recipe.cost && recipe.ids.every(id => quantity(s, id));
        const row = label(recipe.name + ' ' + recipe.cost, 514 + (i % 3) * 217, i >= 3 ? 180 : 238, 205, 42,
            ready ? 0xafff91 : 0xcccccc);
        row.text!.size = 26;
        row.background = '#333333';
        row.solid = true;
        const needs = recipe.ids.map(id => kinds[id].name).join(' + ') + (recipe.tool ? ' + 营火 + ' + kinds[recipe.tool].name : '');
        action(row, needs + ' → ' + kinds[recipe.output].name, () => {
            const error = cook(s, recipe);
            if (error) return notify(error);
            changed();
        });
    }
    if (canPrepare || ground(s).some(a => a.id.startsWith('101.') || a.id.startsWith('98.')))
        label('Shift 点击地面食物或水可直接食用。', 514, 290, 695, 40).text!.size = 24;
    for (const [i, mode] of (['sleep', 'rest'] as const).entries()) {
        const x = 520 + 290 * i;
        if(mode==='rest'){
            const repeat=label('连续歇息',1010,348,175,40);
            repeat.background='#354339';repeat.solid=true;
            action(repeat,'空格停止，发现附近生物自动中断',restLoop);
        }
        const e = add('btn_main_' + mode + '.png', x, 348, 126, 40);
        e.scaleImage = true;
        action(e, mode === 'sleep' ? '睡眠一小时' : '休息一小时', () => endTurn(mode));
    }
    for (const a of ground(s)) {
        const k = kinds[a.id];
        const e = add(k.image, 65 + a.x * 20, 39 + a.y * 20, footprint(a).w*20, footprint(a).h*20);
        e.turns=a.turns;
        e.solid = true;
        e.scaleImage = true;
        if (a.n > 1) label(String(a.n), e.x, e.y, 40, 24).text!.size = 18;
        action(e, k.name + ' × ' + a.n + freshness(a), shift =>
            shift ? eat(a, ground(s)) : go('bag'));
    }
}
function scavenge() {
    const s = game.world;
    if (disabledLimb(s,'左臂') || disabledLimb(s,'右臂')) return notify('手臂失能，无法搜寻。');
    if (!sites(s).length) return notify('这里暂时没有可搜寻的地点。');
    if (s.ap <= 0) return notify('行动点不足，按空格结束回合。');
    s.site = '';
    s.siteIndex = -1;
    s.tools = [];
    go('forest');
}
async function searchPanel() {
    const s = game.world;
    survival();
    const pick = scene === 'forest',
        result = scene === 'forestResult';
    const tutorial = pick && !s.searched.length;
    const stats = searchStats(s, game.skills);
    const locations=sites(s);
    const site=locations.find(a=>a.key===s.site && (s.siteIndex<0 || a.index===s.siteIndex));
    const confirm = () => {
        if (result) return go('map2');
        if (!site) return notify('请选择搜寻地点。');
        if (pick) return go('forestPrep');
        const locked = openLockedSearch(s, game.skills);
        if (locked) return notify(locked);
        const error = search(s,game.skills);
        if (error) return notify(error);
        go('forestResult');
    };
    for (const e of frame.elements) {
        if (e.image?.startsWith('x2_btn_confirm')) action(e, '确认', confirm);
        if (e.image?.startsWith('x2_btn_inv_menu_items')) action(e, '查看物品', () => go('bag'));
        if (e.text?.value.startsWith('行动点:')) e.text.value = '行动点: ' + s.ap.toFixed(2) + '/4';
        if (e.text && e.x === 977)
            e.text.value = '目前所选的应对行动:\n' + (site ? '搜寻' + site.name : '请选择地点');
        if (e.text && e.x === 593 && !result) {
            e.text.value = pick
                ? '这里有 '+locations.length+' 处可搜寻的地点。选择一处地点，或者停止搜寻。'
                : (stats.description ?? '搜寻' + site?.name + '。可选择工具，或直接确认。');
        }
        if (e.text && e.x === 593) {
            e.height = 350;
            if (tutorial) e.text.value = searchText.get(69) ?? e.text.value;
            if (result) e.text.value = searchResultText(s);
        }
        if (e.height === 8 && e.screen[5] === 334)
            e.width = Math.max(
                1,
                Math.round(0.59 * (e.x === 98 ? stats.loot : e.x === 289 ? stats.safe : stats.quiet)),
            );
        if (!e.image && !e.text && e.x === 296 && e.y >= 140 && e.y < 160) {
            e.image = site?.image ?? ('x2_ItmScavenge' + s.site + '.png');
            const img = await load(e.image);
            e.width = img.width;
            e.height = img.height;
            e.screen[4] = 326 - img.width / 2;
            e.screen[5] = 182 - img.height / 2;
        }
        if (pick && e.width === 200 && e.height === 152) {
            if (tutorial) {
                e.width = 520;
                e.height = 360;
                e.screen = [1,0,0,1,66,2];
            } else e.tile = terrainCode(s);
        }
    }
    label(
        result
            ? s.message
            : pick
              ? '选择搜寻地点，确认后准备工具。'
              : '光线不足会降低收获并增加风险。在建筑内使用撬棍会提高收获，也会增加噪声和事故风险。',
        68,
        656,
        860,
        80,
    ).camera = 1;
    if (result) {
        if (s.searchEvent) return;
        let x = 67,
            y = 362,
            row = 0;
        for (const [index, [id, n]] of s.found.entries()) {
            const k = kinds[id];
            if (x + k.w * 20 > 965) {
                x = 67;
                y += row;
                row = 0;
            }
            const icon = add(k.image, x, y, k.w * 20, k.h * 20);
            icon.solid = true;
            const item = s.foundDetails?.[index];
            const contents = item?.inside?.map(a => itemName(a) + ' × ' + a.n).join('、');
            const details = item ? freshness(item) + powerInfo(item) : '';
            action(icon, (item ? itemName(item) : k.name) + ' × ' + n + details + (contents ? '\n内含 ' + contents : ''), () => go('bag'));
            if (n > 1) label(String(n), x, y, 40, 24).text!.size = 18;
            x += k.w * 20;
            row = Math.max(row, k.h * 20);
        }
        return;
    }
    let left = 67,
        top = 362,
        rowHeight = 0,
        right = 529;
    async function option(image: string, name: string, selected: boolean, run: () => void) {
        const img = await load(image);
        if (!selected && left + img.width > 507) {
            left = 67;
            top += rowHeight;
            rowHeight = 0;
        }
        if (!selected) rowHeight = Math.max(rowHeight, img.height);
        const e = add(image, selected ? right : left, selected ? 362 : top, img.width, img.height);
        e.solid = true;
        action(e, name, run, (x, y) => {
            if (y >= 362 && y < 602 && (selected ? x >= 67 && x < 507 : x >= 529 && x < 969)) run();
        });
        if (selected) right += img.width;
        else left += img.width;
    }
    await option('x2_ItmEncExit.png', '停止搜寻', false, () => go('map2'));
    if (pick) {
        for (const a of locations)
            await option(a.image, a.name, site===a, () => {
                s.site = site===a ? '' : a.key;
                s.siteIndex = site===a ? -1 : a.index;
                changed();
            });
    } else {
        const tools = new Set([
            ...Object.values(s.gear),
            ...s.pack.map((a) => a.id),
            ...ground(s).map((a) => a.id),
        ]);
        for (const id of tools) {
            if (!searchToolApplies(s, id)) continue;
            await option(kinds[id].image, kinds[id].name, s.tools.includes(id), () => {
                toggle(s.tools, id);
                changed();
            });
        }
    }
}
let mapScale=0.25,cityOpen=false,cityX=0,cityY=0;
const cameras=[{x:0,y:0},{x:0,y:0}];
let quickPage=0;
let makeCurrent:(()=>void)|undefined;
function landscape(mini: boolean) {
    const s = game.world;
    const ui = frame.elements.filter((e) => e.order >= (mini ? 4 : 10));
    frame.elements = [];
    const scale = mini ? mapScale : 1,pan=cameras[+mini];
    const visited=s.visitedHexes??=[];
    if(!visited.includes(key(s))) visited.push(key(s));
    const cells: NonNullable<Frame['maps']>[number]['cells'] = [];
    frame.maps = [
        {
            before: 0,
            camera: 0,
            image: 'HexSheetSummer' + sky(s).phase + '.png',
            screen: [scale, 0, 0, scale, 760 - 50 * scale, 300 - 46 * scale],
            cells,
        },
    ];
    populate(s, (x,y)=>passable(x,y) && !isMarket(x,y));
    const trackThreshold = 3 + exertion(s,'m_fTrackingThreshold',0,game.skills);
    const detection = 0.5 + trait(s,'BaseDetectionLevel',game.skills);
    const minimum = minimumLight(s,game.skills);
    const period = sky(s).period;
    for (const t of nearby(s, mini, game.skills,scale,pan)) {
        const { dx, dy, code, type, distance } = t;
        const known = t.visible || s.seen.includes(key(t));
        if (known) cells.push({
            name: type.strName,
            srcX: (code % 13) * 100,
            srcY: Math.floor(code / 13) * 152 + (t.visible ? 0 : 76),
            width: 100,
            height: 76,
            x: dx,
            y: dy,
        });
        if(!mini && known){
            if(s.ground[key(t)]?.some(a=>price(a)>0)) add(visited.includes(key(t))?'IcoOldItems.png':'IcoNewItems.png',715+dx,263+dy,20,20).scaleImage=true;
            if(s.searchLocations[key(t)]?.length) add('IcoSearch.png',778+dx,263+dy,20,20).scaleImage=true;
        }
        const dog = s.dogs.find(d => d.x === t.x && d.y === t.y);
        const occupants=s.roamers.filter(a=>key(a)===key(t) && a.hp!==0).sort((a,b)=>leadership(b)-leadership(a));
        const actor = occupants[0];
        const plotCharacters=(s.plot.characters ?? []).filter(a=>key(a)===key(t) &&
            !(s.roamers ?? []).some(r=>r.plotActor && r.creature===a.creature && key(r.home)===key(a)));
        const scouted = s.inspected === key(t);
        const detected = t.visible && canDetect(scouted ? 1 : 0.5,
            Number(type.vLightLevels.split(',')[period]),s.fires[key(t)] ? 0.8 : 0,minimum,detection);
        const spotted = dog && detected;
        const trail = s.tracks[key(t)];
        let hint = '';
        if (plotCharacters.length && t.visible) {
            const names=plotCharacters.map(a=>a.name).join('、');
            hint='剧情人物 · '+names+'（靠近交谈）';
            if (!mini) {
                const icon=add(plotCharacters[0].image,710+dx,253+dy,100,77);
                if (distance>1) action(icon,hint,()=>notify(hint));
            }
        }
        if (!mini && trail && t.visible && distance <= 1 && trail.strength > trackThreshold) {
            const dir = 2 * (trail.to.x - t.x) + (trail.to.y & 1) - (t.y & 1);
            const arrow = trail.to.y < t.y ? ['↖','↑','↗'] : ['↙','↓','↘'];
            hint = (trail.owner??'狗人')+'足迹 ' + arrow[dir+1] + ' · ' + trail.age + ' 小时前';
            const mark = add('IcoTracks0' + Math.min(5, trail.age + 1) + '.png', 721 + dx, 288 + dy, 20, 20);
            if (distance > 1) action(mark, hint, () => notify(hint));
        }
        const cost = movementCost(Number(type.nTerrainCost), s.hiding, s.running);
        if (!mini && t.visible && s.fires[t.x + ',' + t.y])
            add('ItmCampfireOn.png', 755 + dx, 272 + dy, 38, 38).scaleImage = true;
        if (!mini && actor && detected) {
            const profile = species[actor.kind];
            const icon = add(actor.image ?? profile.image, 710 + dx, 253 + dy, 100, 77);
            const info = (actor.name ?? profile.name) + ' · ' + affiliation(s,actor) + ' · ' + actor.activity;
            const details=actorProfile(actor.creature??actor.kind)?.activities??[];
            const observation=details.length?details[s.turn%details.length]:'';
            const effects=statusRows(s,'bDisplayOther',Object.keys(actor.diseases??{}).map(Number)).map(v=>v.name);
            const description=[info,observation,...effects].filter(Boolean).join(' · ');
            if (distance > 1) action(icon, description, () => notify(description));
            else hint = info;
        }
        if (!mini && spotted) {
            const icon = add('CreDogman.png', 710 + dx, 253 + dy, 100, 77);
            if (scouted || s.hiding) add('CurSpy.png', 767 + dx, 273 + dy, 22, 22).scaleImage = true;
            if (distance > 1) action(icon, '狗人 · 健康 ' + dog.hp, () => notify('狗人距离 ' + distance + ' 格'));
        }
        if (mini || (distance > 1 && !(s.aiming && t.visible))) continue;
        const e = add('HexHilight.png', 710 + dx, 254 + dy, 100, 76);
        e.alpha = 0.001;
        action(
            e,
            !known ? '未知地形' : (hint ? hint + '\n' : '') + (distance === 0
                ? type.strName + ' · 查看地面'
                : (spotted ? '狗人出没 · ' : '') + type.strName + ' · ' + cost + ' 行动点'),
            () => {
                if (s.aiming) {
                    if (!t.visible) return notify('目标不在视野内。');
                    const error = inspect(s, t, type.strName);
                    return error ? notify(error) : changed();
                }
                if (!distance) return go('bag');
                if (type.bPassable !== '1') return notify('无法通行。');
                if (s.ap <= 0) return notify('行动点不足，按空格结束回合。');
                if (burden(s) === 3) return notify('负重过高不能移动。');
                const looter = dog ? undefined : actor;
                if ((dog && standing(s,1)<=0) || (looter && !friendly(s,looter))) {
                    const ambush = s.hiding && !canDetect(visibility(s, game.skills), tileLight(s),
                        s.fires[tileKey(s)] ? 0.8 : 0, 0.5, 0.75) && (scouted || game.skills.includes('91.2'));
                    const foeName = dog ? species[1].name : (looter?.name ?? species[looter?.kind ?? 2].name);
                    s.fight = { ...startFight([s.x,s.y], looter?.kind ?? 1),
                        uid: looter?.uid,
                        home: dog ? dog.home : key(looter!.home),
                        hp: dog ? dog.hp : looter!.hp ?? 60,
                        visible: scouted || ambush, opening: ambush, ambush, range: ambush ? ambushRange(s) : 3,
                        name: dog ? undefined : looter?.name, image: dog ? undefined : looter?.image,
                        corpse: dog ? undefined : looter?.corpse };
                    s.message = s.fight.opening ? '伏击成功，首次攻击必定命中。' :
                        s.fight.visible ? '发现' + foeName + '。' : '附近有动静，侦查或逃跑。';
                }
                pan.x=pan.y=0;cue('walk');
                takeStep(s, t, Number(type.nTerrainCost), game.skills, burden(s));
                limitDarkTravel(s, game.skills);
                if (s.fight) {
                    s.hiding = s.running = false;
                    return go('battle');
                }
                let story=0;
                for (const a of [...occupants,...plotCharacters]) {
                    if ('sleepLeft' in a && a.sleepLeft) continue;
                    story=talkTo(s,a.creature??2);
                    if (story) break;
                }
                story ||= beginPlace(s);
                if (story) return showPlace(story);
                s.message = tileKey(s) === '20,164' && s.returnedToCryo && !s.labDiscovered
                    ? '回到冷冻室。按 R 打开营地，可探索走廊。'
                    : '到达' + type.strName + (actor ? ' · 发现' + (actor.name ?? species[actor.kind].name) : '') + (ground(s).length ? '，地上有物品。' : '。');
                changed();
            },
        );
    }
    for (const image of characterLayers(s)) {
        const e = add(image, 760 - (50+pan.x) * scale, 300 - (47+pan.y) * scale, 100 * scale, 77 * scale);
        e.scaleImage = mini;
    }
    for (const position of Object.keys(s.campMarkers??{})) {
        const [x,y]=position.split(',').map(Number);
        const left=760+(2*(x-s.x)+(y&1)-(s.y&1))*80*scale-pan.x*scale;
        const top=300+(y-s.y)*20*scale-pan.y*scale;
        if (left<90 || left>1250 || top<48 || top>624) continue;
        const size=mini?16:26;
        add('IcoCamp.png',left-size/2,top-size,size,size).scaleImage=true;
    }
    for (const [position,title] of Object.entries({...s.plot.personalMarkers,...s.plot.markers})) {
        const [x,y]=position.split(',').map(Number);
        const left=760+(2*(x-s.x)+(y&1)-(s.y&1))*80*scale-pan.x*scale;
        const top=300+(y-s.y)*20*scale-pan.y*scale;
        if (left<105 || left>1240 || top<60 || top>620 || (!mini && position!==tileKey(s))) continue;
        const badge=label(title,left-65,top-56,200,30,0xffd079);
        badge.text!.size=20;
        if (mini) {
            badge.solid=true;
            action(badge,title+' · '+position,()=>notify(title+' · '+position+' · 距离 '+mapDistance(s,{x,y})+' 格'));
            if (s.plot.personalMarkers?.[position] && !s.plot.markers[position]) actions.get(badge)!.context=()=>{
                const name=window.prompt('地图标记名称（留空删除）',title);
                if (name===null) return;
                if (name.trim()) s.plot.personalMarkers[position]=name.trim().slice(0,24);
                else delete s.plot.personalMarkers[position];
                changed();
            };
        }
    }
    if (!mini && shopAt(s)?.buys) {
        const link=label('  交易 · '+shopAt(s)!.name,490,518,420,43,0xffd079);
        link.background='#35463b'; link.solid=true; link.text!.size=25;
        action(link,'打开商店',()=>{go('bag');});
    }
    if (!mini) surroundings(s,[]).filter(id=>/^25\.[0-3]$/.test(id)).forEach((id,i)=>{
        const title='使用'+kinds[id].name;
        const button=label(title,490+i*210,462,205,42,0xffd079);
        button.background='#253329';button.solid=true;button.text!.size=23;
        action(button,title,()=>{
            const error=useResource(s,id);
            if (error) return notify(error);
            s.message=title+(pendingPlotLoot(s).length?' · 地面已满':' · 请查看地面');
            changed();
        });
    });
    const again=reentry(s);
    if (!mini && (again || pendingPlotLoot(s).length)) {
        const pending=!!pendingPlotLoot(s).length;
        const caption=pending ? '领取剧情物品' : '进入 '+(s.plot.markers[tileKey(s)]||encounters.get(again)!.title);
        const button=label(caption,490,570,420,43,0xffd079);
        button.background='#253329';
        button.solid=true;
        button.text!.size=26;
        action(button,caption,()=>{
            if (pending) {
                const complete=collectPlotLoot(s);
                s.message=complete?'物品已放到地面。':'仍有物品待领取，请先整理地面。';
                return changed();
            }
            if (enterPlace(s,again)) showPlace(again);
        });
    }
    if (!mini && terrainCode(s)===20) {
        if(cityOpen){
            const map=add('DMCGate11.png',110-cityX,45-cityY,1478,1074);
            map.scaleImage=true;map.solid=true;
            action(map,'方向键平移城区',()=>{});
            const used=new Map<string,number>();
            for(const entry of dmcChoices(s)){
                const pos=entry.x+','+entry.y,n=used.get(pos)??0;
                used.set(pos,n+1);
                const x=110+entry.x*2-cityX,y=45+entry.y*2-cityY+n*40;
                const spot=label(entry.label,x,y,146,36);
                spot.text!.size=20;spot.background='#203b32';spot.solid=true;
                action(spot,entry.label,()=>{
                    if(!enterPlace(s,entry.encounter))return notify('目前无法前往');
                    cityOpen=false;game.selected=[];showPlace(entry.encounter);
                });
            }
            const close=label('返回 · 方向键平移',1060,48,245,42);
            close.solid=true;close.background='#263932';
            action(close,'关闭城区地图',()=>{cityOpen=false;refresh()});
            return;
        }
        // GUIDMC's downtown hub. The original map screen is replaced by seven
        // data-driven place buttons; the port keeps the map visible and overlays
        // the same entry points in the free right-hand column.
        label(' ',990,58,345,438).background='#17211d';
        const title=label('底特律市中心',1010,68,300,38,0xffd079);
        title.text!.size=26;title.text!.value+=' · 打开地图';title.solid=true;
        action(title,'查看城区地图',()=>{cityOpen=true;refresh()});
        const entries=dmcChoices(s);
        entries.forEach((entry,index)=>{
            const button=label(entry.label,1010,116+index*46,304,38,0xe8e2c7);
            button.solid=true;
            button.background='#354339';
            button.text!.size=24;
            action(button,'进入 '+entry.label,()=>{
                if (!enterPlace(s,entry.encounter)) return notify('目前无法前往'+entry.label+'。');
                game.selected=[];
                showPlace(entry.encounter);
            });
        });
        if (!entries.length) {
            const empty=label('暂时没有可进入的地点。',1012,120,300,60,0xffad45);
            empty.text!.size=24;
        }
    }
    if (!mini && s.aiming) add('CurSpy.png', 779, 298, 22, 22).scaleImage = true;
    if (!mini && (s.hiding || s.running)) {
        const mode = label(s.hiding ? '隐匿' : '奔跑', 736, 219, 86, 28, 0xb3d29c);
        mode.text!.size = 22;
    }
    if (!mini) action(add('btn_main_scavenge.png', 0, 390, 63, 20), '搜寻（E，消耗 1 行动点）', scavenge);
    frame.elements.push(...ui);
    frame.elements.forEach((e, i) => (e.order = i));
}
function freshness(a: Stack) {
    if (a.durability?.length) return ' · 逐件耐久 '+a.durability.map(v=>Math.ceil(v*100)+'%').join(' / ');
    if (a.notes?.length) return '\n' + a.notes.slice(0,a.n).join('\n');
    if (!kinds[a.id].decay) return a.condition !== undefined ? ' · 耐久 ' + Math.ceil(a.condition * 100) + '%' : '';
    return ' · 剩余 ' + Math.ceil((a.condition ?? 1) / kinds[a.id].decay - 1e-8) + ' 小时';
}

function eat(a: Stack, list: Stack[]) {
    const s = game.world;
    if (!consume(s, a, list)) return notify(a.id === '55.2' ? '在营地用净水片处理生水。' : '无法食用。');
    cue('eat');
    const queued=nextPlace(s);
    if (queued) return showPlace(queued);
    s.message = '已使用' + itemName(a) + (s.poison ? ' · 食物中毒' : s.enteritis ? ' · 肠胃炎' : '');
    changed();
}

let craftFrom:Stack|undefined,preferred:Stack|undefined,sourceList:Stack[]|undefined;
let openBag: Stack | undefined;
function parentOf(list: Stack[], target: Stack): Stack | undefined {
    for (const a of list) {
        if (a.inside?.includes(target)) return a;
        const parent = a.inside && parentOf(a.inside, target);
        if (parent) return parent;
    }
}
let cargoSlot = '载具';
function cargoPanel() {
    const s = game.world;
    const slots = ['载具','肩背','手持','外套','护甲','下装','副手','头巾'].filter(slot =>
        slot === '载具' || (s.loaded[slot] && (slot !== '手持' || s.gear[slot].startsWith('5.'))));
    if (!slots.includes(cargoSlot)) cargoSlot = '载具';
    const floor = ground(s);
    const container = s.gear[cargoSlot] && equipped(s,cargoSlot);
    const contents = container ? container.inside! : [];
    const size = container ? capacity(container) : undefined;
    function button(text:string,x:number,y:number,fn:()=>void) {
        const row = label(text,x,y,136,36,0xffcc77);
        row.text!.size=24;
        row.solid=true;
        row.background='#354339';
        action(row,text,fn);
    }
    slots.forEach((slot,i)=>button(slot,500+i*141,50,()=>{cargoSlot=slot;refresh();}));
    const scale=size ? Math.min(20,360/size[0],340/size[1]) : 20;
    if (container && size) {
        label(itemName(container)+'  '+size.join('×')+'  '+Math.ceil(100*(s.condition[cargoSlot]??1))+'%',500,96,660,40).text!.size=24;
        add(null,500,150,size[0]*scale,size[1]*scale);
        button('卸到地面',880,175,()=>removeGear(s,cargoSlot,false)?changed():notify('地面空间不足。'));
        button('整理',880,220,()=>sortGrid(contents,size)?changed():notify('空间不足。'));
    } else label('点击地面的车或雪橇开始拖行',500,165,650,42).text!.size=26;
    label('负重 '+weight(s).toFixed(2)+' / '+loadLimit(s)+' kg',500,510,665,40).text!.size=25;
    label('点击物品转移，拖动指定位置。拖行时无法奔跑。',500,565,810,40).text!.size=23;
    for (const list of [floor,contents]) for (const a of list) {
        const outside = list===floor, k=kinds[a.id];
        const cell=outside?20:scale;
        const x=(outside?65:500)+cell*a.x, y=(outside?39:150)+cell*a.y;
        const icon=add(k.image,x,y,footprint(a).w*cell,footprint(a).h*cell);
        icon.turns=a.turns;
        icon.rotatable=true;
        icon.solid=icon.scaleImage=true;
        if (a.n>1) label(String(a.n),x,y,50,25).text!.size=18;
        function transfer(into:boolean,col?:number,row?:number,count=a.n,rotation=0) {
            if (into && !container && slotsByItem[a.id]==='载具') {
                if (!equip(s,a)) return notify('无法装备载具。');
            } else if (into ? !container || !storeInside(container,a,list,col,row,count,rotation)
                            : !transferItem(s,a,list,floor,false,col,row,count,rotation)) return notify('容器不兼容或空间不足。');
            playItem(a.id,1);
            if(col===undefined)fly(kinds[a.id].image,icon.x,icon.y,into?505:75,into?155:45);
            changed();
        }
        action(icon,itemName(a)+' · '+mass(a).toFixed(2)+' kg · A/D 旋转'+splitHint(a),(shift,ctrl)=>transfer(outside,undefined,undefined,transferCount(a,shift,ctrl)),(px,py,rotation)=>{
            if (px>=65 && px<465 && py>=39 && py<619)
                transfer(false,Math.floor((px-65)/20),Math.floor((py-39)/20),a.n,rotation);
            else if (px>=500 && px<860 && py>=150 && py<490)
                transfer(true,Math.floor((px-500)/scale),Math.floor((py-150)/scale),a.n,rotation);
        });
        actions.get(icon)!.hover=()=>playItem(a.id,0);
        actions.get(icon)!.context=()=>itemMenu(s,a,list,icon);
    }
}
function activateItem(s:World,a:Stack,list:Stack[]) {
    const error=useItem(s,a,list);
    if (error) return notify(error);
    s.message='已使用'+itemName(a);
    playItem(a.id,0);
    const event=nextPlace(s);
    if (event) showPlace(event); else changed();
}
function itemMenu(s:World,a:Stack,list:Stack[],entry:Draw) {
    if (busy || incapacitated() || !list.includes(a)) return;
    modal(itemName(a)+' × '+a.n+freshness(a)+powerInfo(a));
    const box=document.createElement('div');
    box.className='item-menu';
    dialog.querySelector('p')!.append(box);
    function option(title:string,fn:()=>void) {
        const b=document.createElement('button');
        b.type='button'; b.textContent=title;
        b.onclick=()=>{
            dialog.onclose=()=>{dialog.onclose=null;if (list.includes(a)) fn();};
            dialog.close();
        };
        box.append(b);
    }
    const digital=digitalFile(a);
    if (a.id in remedies) option('治疗',()=>useMedicine(list,a));
    else if (/^(98|101)\./.test(a.id)) option('使用',()=>eat(a,list));
    if (a.id==='55.2') for (const wound of s.wounds.filter(w=>w.cut))
        option('消毒 · '+wound.site,()=>useMedicine(list,a,wound));
    if (digital) {
        option('查看文件',()=>modal(fileDetails(a)));
        const host=parentOf(s.pack,a);
        if (host && softwareVisible(host)) {
            if (['35.4','35.6'].includes(a.id)) option('切换手电筒',()=>{
                const target=flashlightMode(host);
                if (!target) return notify('该设备无法运行此软件');
                host.id=target;changed();
            });
            if (['35.5','35.7'].includes(a.id) && navigation(s)) option('打开导航',()=>go('minimap'));
            if (['35.1','35.2','35.3'].includes(a.id) && host.id==='8.6') {
                const target=['8.7','8.11','8.15'][Number(a.id.split('.')[1])-1];
                for (const device of s.pack.filter(b=>b.id===target)) option('解锁 '+itemName(device),()=>{
                    const error=unlockDevice(s,device,game.skills);
                    if (error) return notify(error);
                    s.message='解锁完成 · '+itemName(device);changed();
                });
            }
        }
    }
    if (generalUse(a.id)) option('使用',()=>activateItem(s,a,list));
    if (scene==='camp' || scene==='vehicle') {
        option('转移',()=>actions.get(entry)?.run(false,false));
        if (a.n>1) option('转移一个',()=>actions.get(entry)?.run(false,true));
    } else if (!digital) {
        option(list===ground(s)?'拾取':'放下',()=>actions.get(entry)?.run(false,false));
        if (a.n>1) option('转移一个',()=>actions.get(entry)?.run(false,true));
        if (s.pack.includes(a) && capacity(a)) option('打开容器',()=>{openBag=a;refresh();});
        if (slotsByItem[a.id] && !openBag) {
            option('装备',()=>equip(s,a)?changed():notify('无法装备'));
            if (['左鞋','右鞋'].includes(slotsByItem[a.id]))
                option('穿到另一只脚',()=>equip(s,a,true)?changed():notify('无法装备'));
            if (['手持','上衣'].includes(slotsByItem[a.id]))
                option(slotsByItem[a.id]==='手持'?'装备到副手':'装备到内衬',()=>equip(s,a,true)?changed():notify('无法装备'));
        }
        if (a.inside?.length && !a.id.startsWith('8.')) option('清空到地面',()=>{
            if (!emptyContainer(s,a)) return notify('无法倒出数字文件。');
            openBag=undefined;changed();
        });
        if (switchTarget(a.id)) option('切换开关',()=>toggleDevice(a)?changed():notify('电量不足'));
        if (a.id.startsWith('8.') && softwareVisible(a)) option('查看软件',()=>{
            const files=(a.inside??[]).filter(digitalFile);
            modal([itemName(a)+powerInfo(a),...files.map(file=>fileDetails(file)+
                (['35.8','35.9'].includes(file.id)?' · RFID 伪装（剧情选项）':''))].join('\n'));
        });
        const lid=lidTarget(a.id);
        if (lid) option(['8.2','8.5'].includes(a.id)?'展开电脑':'合上电脑',()=>{a.id=lid;changed();});
        option('用于合成',()=>{craftFrom=a;sourceList=list;go('craft');});
    }
    option(digital?'删除文件':'删除物品',()=>deleteItem(s,a,list));
}
let takeMode=false,heldMode='';
function updateMode() {
    const mode=heldMode==='2'?'使用':heldMode==='3'?'删除':takeMode?'拾取':'拖拽';
    app.canvas.dataset.itemMode=mode;
    const hint=document.getElementById('item-mode')!;
    hint.hidden=scene!=='bag'||!!market;
    hint.textContent='1 '+(takeMode?'拾取':'拖拽')+'  ·  按住 2 使用 / 3 删除  ·  当前 '+mode;
}
function deleteItem(s:World,a:Stack,list:Stack[]) {
    modal('永久删除 '+itemName(a)+' × '+a.n+' 及其内容？',()=>{
        const i=list.indexOf(a);
        if (i<0) return;
        list.splice(i,1);
        if (!list.length && s.camps[tileKey(s)]?.sites.some(site=>site.items===list)) markCamp(s,tileKey(s),false);
        changed();
    });
}
function inventory() {
    const s = game.world;
    if (openBag && !s.pack.includes(openBag) && !parentOf(s.pack, openBag)) openBag = undefined;
    const pocket = openBag;
    const carried = pocket ? (pocket.inside ??= []) : s.pack;
    const size = pocket ? capacity(pocket)! : packSize(s);
    const pitch=Math.min(20,200/size[0],200/size[1]);
    function unload(slot: string, toPack: boolean) {
        if (kinds[s.gear[slot]]?.locked) return notify('装备锁定，无法手动卸下。');
        if (!removeGear(s, slot, toPack)) return notify('空间不足，请先整理。');
        openBag = undefined;
        changed();
    }
    for (const e of frame.elements) if (e.image === 'x2_ItmHospitalGown.png') e.alpha = 0;
    for (const slot of ['上衣', '外套', '护甲']) {
        const id = s.gear[slot];
        if (!id) continue;
        const name = kinds[id].image.replace('Stored', '');
        const tall = id === '78.4' || id === '78.2';
        const e = add(name, 418, tall ? 30 : 48, 484, tall ? 600 : 564);
        action(e, itemName(equipped(s,slot)) + ' · 点击卸下', (shift) => unload(slot, shift));
    }
    if (s.gear['肩背']==='23.1') add('x2_ItmCrowbarSlingWorn.png', 418, 30, 484, 600);
    if (s.gear['颈部'] === '100.2') add('x2_ItmBinocularsStrapWorn.png', 620, 95, 80, 166);
    if (s.gear['颈部'] === '100.4') add('x2_ItmRifleScopeStrapWorn.png', 600, 110, 120, 98);
    const held = s.gear['手持'];
    if (held === '23.0') add('x2_ItmCrowbarHeld.png', 386, 242, 340, 300);
    else if (held) {
        const k = kinds[held];
        add(k.image, 546 - k.w * 10, 350 - k.h * 10, k.w * 20, k.h * 20);
    }
    if (s.gear['背包']) {
        const bag = add(kinds[s.gear['背包']].image, 790, 59, 120, 140);
        bag.scaleImage = bag.solid = true;
        if (size[0]*pitch<200) label('',925+size[0]*pitch,39,200-size[0]*pitch,200).background='#202425';
        if (size[1]*pitch<200) label('',925,39+size[1]*pitch,size[0]*pitch,200-size[1]*pitch).background='#202425';
        action(bag, '点击卸下背包并保留内容', () => unload('背包', false));
        add(null,925,39,size[0]*pitch,size[1]*pitch);
    }
    const load = weight(s);
    if (!pocket || !flashlightMode(pocket)) label('负重 ' + load.toFixed(2) + ' / ' + loadLimit(s) + ' kg', 925, 243, 415, 40, load >= loadLimit(s)/4 ? 0xffab52 : 0xffffff);
    if (!pocket) label('Shift 点击打开\nA/D 旋转 · X 换手\nJ 日志 · 拖入装弹', 1135, 100, 218, 118).text!.size=25;
    if (pocket) {
        if (pocket.id.startsWith('8.') && softwareVisible(pocket)) {
            const files=label('文件传输',1140,13,164,30,0xffcc77);
            files.solid=true;
            files.text!.size=21;
            action(files,'将应用或数据移动至另一台已开机设备',()=>{
                const data=pocket.inside?.filter(digitalFile)??[];
                const targets=s.pack.filter(a=>a!==pocket && a.id.startsWith('8.') && softwareVisible(a));
                if (!data.length || !targets.length) return notify('需要文件及另一台已开机、解锁的设备。');
                modal('选择要移动的文件及目标设备');
                for (const file of data) for (const to of targets) {
                    const button=document.createElement('button');
                    button.type='button';
                    button.textContent=itemName(file)+' → '+itemName(to)+' #'+(s.pack.indexOf(to)+1);
                    button.onclick=()=>{
                        dialog.close();
                        if (!sendFile(pocket,to,file)) return notify('目标设备不兼容或空间不足。');
                        changed();
                    };
                    dialog.querySelector('p')!.append(document.createElement('br'),button);
                }
            });
        }
        const parent = parentOf(s.pack, pocket);
        const back = label(parent ? ' 返回上层' : ' 返回背包', size[0]*pitch <= 80 ? 1010 : 1140, 46, 120, 34);
        label(itemName(pocket) + powerInfo(pocket), 1135, 90, 220, 98).text!.size = 23;
        if (switchTarget(pocket.id)) {
            const key = label('切换开关', 1140, 190, 160, 38);
            key.solid = true;
            key.background = '#354339';
            action(key, '打开或关闭设备', () =>
                toggleDevice(pocket) ? changed() : notify('请装入电量充足的电池。'),
            );
        }
        if (['8.3','8.7','8.11','8.15'].includes(pocket.id)) {
            const button=label('解锁设备',1140,283,165,40,0xffcc77);
            button.solid=true;
            button.background='#354339';
            action(button,'运行设备解锁程序',()=>{
                const error=unlockDevice(s,pocket,game.skills);
                if(error) return notify(error);
                s.message='解锁完成 · '+itemName(pocket);
                changed();
            });
        }
        const mode=flashlightMode(pocket);
        if(mode){
            const app=label('手电应用',1140,239,160,35);
            app.solid=true;
            app.background='#354339';
            action(app,'切换照明模式',()=>{ pocket.id=mode;changed(); });
        }
        back.text!.size = 26;
        back.background = '#354339';
        back.solid = true;
        action(back, '返回上层', () => {
            openBag = parent;
            refresh();
        });
    }
    if (s.loaded['手持']?.length && !held.startsWith('5.')) {
        const text=s.loaded['手持'].map(a=>itemName(a)+' ×'+a.n).join('、');
        const button=label('卸弹',1155,277,138,26);
        button.text!.size=23;
        button.solid=true;
        button.background='#354339';
        action(button,text+' · 卸到地面',()=>unloadWeapon(s)?changed():notify('地面空间不足。'));
    }
    for (const [i, slot] of ['手持', '肩背', '颈部', '上衣', '外套', '护甲','照明','眼部'].entries()) {
        const id = s.gear[slot],
            y = i>=6?565:302 + (i % 3) * 92,
            x = i < 3 || i===6 ? 930 : i===7 ? 1210 : 1155;
        label(slot, x, y, 90, 34);
        if (!id) continue;
        const k = kinds[id],
            icon = add(k.image, x + 74, y, Math.min(i < 3 ? 140 : 96, k.w * 20), Math.min(70, k.h * 20));
        icon.scaleImage = icon.solid = true;
        const percent = Math.ceil((s.condition[slot] ?? 1) * 100);
        label(percent + '%', x, y + 32, 75, 25, percent <= 25 ? 0xff7540 : 0xc5d5c9).text!.size = 23;
        action(icon, itemName(equipped(s,slot)) + powerInfo(equipped(s,slot)) + ' · 点击卸到地上，Shift 点击放回背包', (shift) => unload(slot, shift));
    }
    for (const [i,slot] of ['副手','内衬'].entries()) {
        const id=s.gear[slot];
        const row=label(slot+' · '+(id?itemName(equipped(s,slot)).slice(0,7):'拖入装备'),485+i*214,486,210,36);
        row.solid=true; row.background='#354339'; row.text!.size=19;
        action(row,'点击卸下 · X 交换主副手',shift=>{if(id) unload(slot,shift);});
    }
    for (const [i,slot] of ['下装','头巾','左鞋','右鞋','左手套','右手套','项链','左手腕','右手腕','肩带'].entries()) {
        const id = s.gear[slot];
        if (!id) continue;
        const row = label(slot+' '+Math.ceil(100*(s.condition[slot]??1))+'%',485+(i%3)*142,530+Math.floor(i/3)*40,138,35);
        row.solid = true;
        row.background='#354339';
        row.text!.size=21;
        action(row,itemName(equipped(s,slot))+' · 点击卸下',shift=>unload(slot,shift));
    }
    for (const pack of [false, true]) {
        const list = pack ? carried : ground(s);
        const sort = frame.elements.find((e) => e.order === (pack ? 67 : 92))!;
        action(sort, '整理物品', () =>
            sortGrid(list, pack ? size : false) ? changed() : notify('空间不足。'),
        );
        for (const a of list) {
            if (pack && pocket && digitalFile(a) && !softwareVisible(pocket)) continue;
            const k=kinds[a.id], cell=pack?pitch:20,
                x=(pack?925:65)+cell*a.x, y=39+cell*a.y;
            const e=add(k.image,x,y,footprint(a).w*cell,footprint(a).h*cell);
            e.turns=a.turns;
            e.rotatable=true;
            e.solid = true;
            e.scaleImage = true;
            if (a.n > 1) {
                const count = label(String(a.n), x, y, 40, 28);
                count.text!.size = 18;
            }
            action(
                e,
                itemName(a) + ' × ' + a.n + ' · ' + mass(a).toFixed(2) + ' kg' + freshness(a) + powerInfo(a)
                    + splitHint(a)+' · 拖动时 A/D 旋转 · 拖到副手或内衬换装',
                (shift, ctrl) => {
                    playItem(a.id,1);
                    if (pack && pocket && digitalFile(a)) return notify('请使用文件传输。');
                    const count = transferCount(a,shift,ctrl);
                    if (ctrl) shift = false;
                    if (shift && pack && !a.id.startsWith('3.') && capacity(a) && (!slotsByItem[a.id] || a.id.startsWith('5.') || !!switchTarget(a.id) || !!pocket) && !remedies[a.id]) {
                        openBag = a;
                        refresh();
                        return;
                    }
                    if (shift && pack && pocket) {
                        if (!fitsPack(s,a) || !transferItem(s,a, list, s.pack, packSize(s)))
                            return notify('背包空间不足。');
                        openBag = undefined;
                        changed();
                        return;
                    }
                    if (shift && slotsByItem[a.id])
                        return equip(s, a) ? changed() : notify('无法换装，空间不足。');
                    if (shift && pack) {
                        if (remedies[a.id]) return useMedicine(list, a);
                        return eat(a, list);
                    }
                    if (!pack && !s.gear['背包']) return notify('请先装备背包。');
                    if (!pack && pocket) {
                        if (!storeInside(pocket, a, list, undefined, undefined, count)) return notify('容器不兼容或空间不足。');
                        return changed();
                    }
                    if (!pack && !fitsPack(s,a)) return notify('背包不兼容，请使用合适的容器。');
                    if (!transferItem(s,a, list, pack ? ground(s) : carried, pack ? false : size, undefined, undefined, count))
                        return notify('空间不足。');
                    fly(kinds[a.id].image,e.x,e.y,pack?75:925,55);
                    changed();
                },
                (px, py,rotation) => {
                    if (pack && pocket && digitalFile(a)) return notify('请使用文件传输。');
                    if (px>=480 && px<925 && py>=480 && py<527 && ['手持','上衣'].includes(slotsByItem[a.id]))
                        return equip(s,a,true) ? changed() : notify('无法换装');
                    if (px>=1004 && px<1144 && py>=302 && py<372 && s.loaded['手持']) {
                        if (!storeInside(equipped(s,'手持'),a,list)) return notify('弹药不匹配或已装满。');
                        return changed();
                    }
                    if (slotsByItem[a.id] && px >= 480 && px < 925 && py < 620)
                        return equip(s, a) ? changed() : notify('无法换装，空间不足。');
                    const dest = px >= 925 && px < 1125 && py >= 39 && py < 239;
                    if (!dest && !(px >= 65 && px < 465 && py >= 39 && py < 619)) return;
                    const col=Math.floor((px-(dest?925:65))/(dest?pitch:20)),
                        row=Math.floor((py-39)/(dest?pitch:20));
                    if (dest && !s.gear['背包']) return notify('请先装备背包。');
                    const target = (dest ? carried : ground(s)).find(
                        (b) =>
                            b !== a &&
                            capacity(b) &&
                            col >= b.x &&
                            row >= b.y &&
                            col < b.x + footprint(b).w &&
                            row < b.y + footprint(b).h,
                    );
                    if (target || (dest && pocket)) {
                        const ok = target
                            ? storeInside(target,a,list,undefined,undefined,a.n,rotation)
                            : storeInside(pocket!, a, list, col, row,a.n,rotation);
                        if (!ok) return notify('容器不兼容或空间不足。');
                        return changed();
                    }
                    if (dest && !pack && !fitsPack(s,a)) return notify('背包不兼容，请使用合适的容器。');
                    if (!transferItem(s,a, list, dest ? carried : ground(s), dest ? size : false, col, row,a.n,rotation))
                        return notify('位置被占用或空间不足。');
                    changed();
                },
            );
            actions.get(e)!.hover=()=>playItem(a.id,0);
            const itemAction=actions.get(e)!;
            const normal=itemAction.run;
            itemAction.run=(shift,ctrl)=>{
                if (heldMode==='3') return deleteItem(s,a,list);
                if (heldMode==='2') {
                    if (remedies[a.id]) return useMedicine(list,a);
                    if (/^(98|101)\./.test(a.id)) return eat(a,list);
                    if (generalUse(a.id)) return activateItem(s,a,list);
                    if (slotsByItem[a.id]) return equip(s,a)?changed():notify('无法装备');
                    return itemMenu(s,a,list,e);
                }
                normal(shift,ctrl);
            };
            itemAction.context=()=>itemMenu(s,a,list,e);
            actions.get(e)!.preview=(px,py,turns)=>{
                const dest=px>=925 && px<1125 && py>=39 && py<239;
                if (!dest && !(px>=65 && px<465 && py>=39 && py<619)) return;
                const grid=dest?carried:ground(s),step=dest?pitch:20;
                const x=Math.floor((px-(dest?925:65))/step),y=Math.floor((py-39)/step);
                if (grid.some(b=>b!==a && capacity(b) && x>=b.x && y>=b.y && x<b.x+footprint(b).w && y<b.y+footprint(b).h)) return;
                if (dest && !pack && !(pocket?accepts(pocket,a):fitsPack(s,a))) return false;
                return insert(structuredClone(grid.filter(b=>b!==a)),a.id,a.n,dest?size:false,x,y,
                    {...a,turns:((a.turns??0)+turns)%4});
            };
        }
    }
}
let recipeIndex = -1,
    recipeTab = false,
    recipePage = 0,
    category = 0,
    filter = '',
    materialPage = 0;
let chosen: string[][] = [];
const categories = ['全部', '可制作', '工具', '武器', '食物', '医务', '载具', '杂项', '其他', '拆解', '已学会'];
async function crafting() {
    const s = game.world;
    const skills = game.skills;
    const counts = stock(s, skills);
    makeCurrent=undefined;
    const recipes = book.map(r=>r.secret && s.knownRecipes.includes(r.id!)?{...r,name:r.secret}:r);
    for (const a of [...ground(s), ...s.pack]) {
        const undo = reverseRecipe(a);
        if (undo && !recipes.some((r) => r.id === undo.id && r.preview === undo.preview)) recipes.push(undo);
    }
    if (craftFrom) {
        preferred=craftFrom;
        const id=preferred.id;
        craftFrom=undefined;
        const matches=recipes.filter(r=>r.parts.some(p=>p.ids.includes(id)));
        const match=matches.map(r=>autoRecipe(s,r,skills,preferred)).find(Boolean);
        const selected=match?recipes.find(r=>r.id===match.recipe.id):matches[0];
        if (selected) {
            recipeIndex=recipes.indexOf(selected);
            chosen=match?.plan??[];
        } else notify('没有对应配方。');
    }
    const recipe = recipes[recipeIndex];
    function select(index: number) {
        if (index!==recipeIndex) preferred=undefined;
        const match=autoRecipe(s,recipes[index],skills,preferred);
        recipeIndex=match?recipes.findIndex(r=>r.id===match.recipe.id&&r.preview===match.recipe.preview):index;
        chosen=match?.plan??[];
        if (recipeIndex!==index) notify('已匹配替代配方 · '+recipes[recipeIndex].name);
        refresh();
    }
    function button(
        text: string,
        x: number,
        y: number,
        w: number,
        h: number,
        tip: string,
        run: () => void,
        active = false,
        color = 0xe3e7e4,
    ) {
        const e = label(text, x, y, w, h, color);
        e.text!.size = 29;
        e.text!.align = 'center';
        e.background = active ? '#425c50' : '#303636';
        e.solid = true;
        action(e, tip, run);
        return e;
    }
    function icon(id: string, x: number, y: number, w: number, h: number) {
        const k = kinds[id];
        if (!k) return;
        const scale = Math.min(w / k.w, h / k.h, 20);
        const e = add(
            k.image,
            x + (w - k.w * scale) / 2,
            y + (h - k.h * scale) / 2,
            k.w * scale,
            k.h * scale,
        );
        e.scaleImage = true;
        return e;
    }
    function pageControls(n: number, current: number, set: (p: number) => void, y: number) {
        button('◀ 上页', 73, y, 118, 32, '上一页', () => set((current + n - 1) % n));
        button(current + 1 + ' / ' + n, 194, y, 154, 32, '返回第一页', () => set(0));
        button('下页 ▶', 351, y, 122, 32, '下一页', () => set((current + 1) % n));
    }
    for (const e of [...frame.elements]) {
        if (recipe && e.order === 78 && e.text) e.text.value = '所需材料和工具（点击切换）';
        if (recipe && e.order === 79 && e.text) e.text.value = '制作结果';
        if (e.order === 82 && recipes.length) {
            action(e, '下一配方', () => select((recipeIndex + 1) % recipes.length));
            const prev=add('x2_btn_craft_prev.png',e.x,e.y+52,e.width,e.height);
            action(prev,'上一配方',()=>select(recipeIndex<=0?recipes.length-1:recipeIndex-1));
        }
        if (e.order === 83 || e.order === 84) {
            const tab = e.order === 83;
            e.image =
                'x2_btn_craft_' + (tab ? 'recipes' : 'avail') + (tab === recipeTab ? '_on' : '') + '.png';
            action(e, tab ? '合成表' : '素材栏', () => {
                recipeTab = tab;
                refresh();
            });
        }
    }
    const known=s.knownRecipes.map(id=>recipes.findIndex(r=>r.id===id)).filter(i=>i>=0);
    const pageCount=Math.ceil(known.length/6);
    if(pageCount){
        quickPage%=pageCount;
        known.slice(quickPage*6,quickPage*6+6).forEach((i,n)=>{
            const r=recipes[i];
            const b=button(r.name.slice(0,5),664+94*n,578,91,32,r.name,()=>select(i),recipeIndex===i);
            b.text!.size=16;
        });
        if(pageCount>1)button('›',1230,578,48,32,'下一页已学配方',()=>{quickPage=(quickPage+1)%pageCount;refresh()});
    }
    if (recipeTab) {
        const rows = recipes
            .map((r, i) => ({ r, i, ready: s.ap >= r.cost && !!autoRecipe(s, r, skills) }))
            .filter(({ r, ready }) => {
                const type = categories[category];
                if (type === '可制作' && !ready) return false;
                if (type === '已学会' && !s.knownRecipes.includes(r.id ?? '')) return false;
                if (type !== '已学会' && category >= 2 && (r.id?.startsWith('undo/') ? '拆解' : r.category) !== type) return false;
                if (!filter) return true;
                if (/^\d+$/.test(filter)) return r.id === filter;
                return (
                    r.id === filter ||
                    r.name.includes(filter) ||
                    productList(r).some((n) => n.includes(filter)) ||
                    r.parts.some(
                        (p) =>
                            p.name?.includes(filter) ||
                            p.ids.some((k) => k === filter || kinds[k].name.includes(filter)),
                    )
                );
            });
        const pages = Math.max(1, Math.ceil(rows.length / 17));
        recipePage = Math.min(pages - 1, recipePage);
        rows.slice(recipePage * 17, recipePage * 17 + 17).forEach(({ r, i, ready }, index) => {
            const needs = r.parts.map((p) => (p.tool ? '工具 ' : '') + p.name + ' ×' + p.count).join('\n');
            const title = r.name.length > 20 ? r.name.slice(0, 19) + '…' : r.name;
            const row = button(
                ' ' + (r.id?.startsWith('undo/') ? '' : '#' + r.id + ' ') + title,
                73,
                39 + 29 * index,
                400,
                28,
                '#' +
                    r.id +
                    ' ' +
                    r.name +
                    '\n' +
                    needs +
                    '\n→ ' +
                    productList(r).join('、') +
                    '\n消耗 ' +
                    r.cost +
                    ' 行动点',
                () => select(i),
                i === recipeIndex,
                ready ? 0xafff91 : 0xeeeeee,
            );
            row.text!.align = 'left';
        });
        if (!rows.length) label('没有匹配的配方', 95, 65, 360, 40);
        pageControls(
            pages,
            recipePage,
            (p) => {
                recipePage = p;
                refresh();
            },
            540,
        );
        button(
            categories[category] + ' · ' + rows.length,
            73,
            578,
            156,
            36,
            '切换分类，查看可制作、工具、武器、拆解和已学会的配方',
            () => {
                category = (category + 1) % categories.length;
                recipePage = 0;
                refresh();
            },
        );
        button(
            filter ? '清除筛选' : '搜索',
            232,
            578,
            119,
            36,
            filter || '按名称、材料、物品或配方 ID 查找',
            () => {
                filter = filter ? '' : (prompt('输入配方、材料名称或 ID') ?? '').trim();
                recipePage = 0;
                refresh();
            },
        );
        button('重置', 354, 578, 119, 36, '恢复全部配方', () => {
            filter = '';
            category = recipePage = 0;
            refresh();
        });
    } else {
        const materials = skills
            .filter((id) => id.startsWith('91.'))
            .map((id) => {
                const { name, image } = items.get(id) ?? kinds[id];
                return { name, image, id };
            });
        for (const id of [s.gear['上衣'], s.gear['外套'], s.gear['护甲']].filter(Boolean))
            materials.push({ id, image: kinds[id].image, name: kinds[id].name });
        for (const [image, name] of [
            ['Talisman', '护身符'],
            ['HospitalWristStrap', '医院腕带'],
        ])
            materials.push({ name, image: 'x2_Itm' + image + 'Stored.png', id: '' });
        for (const [id, n] of counts)
            if (!skills.includes(id))
                materials.push({ id, image: kinds[id].image, name: kinds[id].name + ' × ' + n });
        const pages = [new Set<number>()];
        const placements = [];
        for (const { image, id, name } of materials) {
            const img = await load(image);
            const w = Math.min(20, Math.ceil(img.width / 20)),
                h = Math.min(27, Math.ceil(img.height / 20));
            let occupied = pages[pages.length - 1];
            for (let cell = 0; ; cell++) {
                if (cell === 540) {
                    occupied = new Set();
                    pages.push(occupied);
                    cell = 0;
                }
                const col = cell % 20,
                    row = Math.floor(cell / 20);
                if (col + w > 20 || row + h > 27) continue;
                const area = Array.from({ length: w * h }, (_, i) => cell + (i % w) + 20 * Math.floor(i / w));
                if (area.some((c) => occupied.has(c))) continue;
                area.forEach((c) => occupied.add(c));
                placements.push({ image, id, name, col, row, page: pages.length - 1, w, h });
                break;
            }
        }
        materialPage = Math.min(materialPage, pages.length - 1);
        for (const { image, id, name, col, row, page, w, h } of placements) {
            if (page !== materialPage) continue;
            const e = add(image, 73 + 20 * col, 39 + 20 * row, w * 20, h * 20);
            e.solid = e.scaleImage = true;
            action(e, name, () => {
                const fits = (r: typeof recipe) => r.parts.some((p) => p.ids.includes(id));
                const alt=recipe && autoRecipe(s,recipe,skills,preferred);
                const index=alt?.plan.flat().includes(id)?recipes.findIndex(r=>r.id===alt.recipe.id):recipe && fits(recipe)?recipeIndex:recipes.findIndex(fits);
                if (index < 0) return notify('当前配方暂不使用该素材。');
                if (index !== recipeIndex) preferred=undefined;
                if (index !== recipeIndex) chosen = alt && alt.recipe.id===recipes[index].id?alt.plan:planRecipe(s,recipes[index],skills)??[];
                recipeIndex = index;
                const slot = recipes[index].parts.findIndex((p) => p.ids.includes(id));
                chosen[slot] = Array(recipes[index].parts[slot].count).fill(id);
                refresh();
            });
        }
        if (pages.length > 1)
            pageControls(
                pages.length,
                materialPage,
                (p) => {
                    materialPage = p;
                    refresh();
                },
                582,
            );
    }
    if (craftLab) {
        function grant(id: string) {
            if (id.startsWith('91.')) {
                if (!skills.includes(id)) skills.push(id);
                return true;
            }
            return insert(ground(s), id, 1, false);
        }
        button('实验取物', 485, 455, 156, 36, '仅实验存档 · 按编号或完整名称添加一件物品', () => {
            const q = prompt('输入物品编号（如 46.0）或完整名称')?.trim();
            if (!q) return;
            const id = Object.keys(kinds).find((id) => id === q || kinds[id].name === q);
            if (!id) return notify('未找到物品');
            if (!grant(id)) return notify('地面已满');
            changed();
        });
        if (recipe && samples.has(recipe.id!))
            button('一键备料', 485, 499, 156, 36, '替换实验物品和技能，使用原版验证时的组合', () => {
                const ids = samples.get(recipe.id!)!;
                Object.assign(s, freshWorld(), { gear: {}, ap: 10 });
                skills.length = 0;
                for (const id of ids) grant(id);
                if (ids.includes('19.4')) prepareTester(ground(s).find((a) => a.id === '19.4')!);
                chosen = planRecipe(s, recipe, skills) ?? [];
                changed();
            });
    }
    if (!recipe) return;
    const reserved = new Map<string, number>();
    recipe.parts.forEach((part, i) => {
        const cols = recipe.parts.length <= 3 ? 3 : 4;
        const w = Math.floor(656 / cols),
            h = Math.floor(216 / Math.ceil(recipe.parts.length / cols));
        const x = 657 + (i % cols) * w,
            y = 26 + Math.floor(i / cols) * h;
        const available = (id: string) =>
            part.tool && useCost(id) ? toolStock(s, id) : (counts.get(id) ?? 0) + (part.tool && Object.values(s.gear).includes(id) ? 1 : 0);
        const options = part.ids;
        const fallback = options.find((id) => available(id) >= part.count) ?? options[0];
        if (!fallback) {
            button('原版条件冲突', x, y, w - 3, h - 3, part.name + ' 同时要求和禁止属性 56', () => {});
            return;
        }
        const group = (chosen[i] ??= Array(part.count).fill(fallback));
        const unique = [...new Set(group)];
        let n = 0;
        for (const id of unique) {
            const used = part.tool ? 0 : (reserved.get(id) ?? 0);
            const needed = group.filter((k) => k === id).length;
            const availableCount = Math.max(0, available(id) - used);
            n += unique.length === 1 ? availableCount : Math.min(availableCount, needed);
            if (!part.tool) reserved.set(id, used + needed);
        }
        const id = group[0];
        const tip =
            (useCost(id) ? '需要内置电量 ×' + useCost(id) + '\n' : '') +
            (part.tool ? '工具 · ' : '材料 · ') +
            part.name +
            '\n' +
            unique.map((k) => kinds[k].name + ' ×' + group.filter((a) => a === k).length).join('、') +
            '\n可替换为 ' +
            options
                .slice(0, 10)
                .map((k) => kinds[k].name)
                .join(' / ') +
            (options.length > 10 ? '…' : '');
        const cycle = () => {
            chosen[i] = Array(part.count).fill(options[(options.indexOf(id) + 1) % options.length]);
            refresh();
        };
        const cell = button('', x, y, w - 3, h - 3, tip, cycle);
        cell.background = '#282e2b';
        icon(id, x + 3, y + 3, h < 100 ? 48 : w - 6, h < 100 ? h - 9 : h - 56);
        const tx = h < 100 ? x + 53 : x + 4,
            ty = h < 100 ? y + 10 : y + h - 51;
        const title =
            (useCost(id) && counts.get(id) && !available(id) ? '缺电 ' : part.tool ? '工具 ' : '') +
            (part.name ?? kinds[id].name);
        label(title.slice(0, h < 100 ? 7 : 13), tx, ty, w - (tx - x) - 3, 24).text!.size = 24;
        label(
            n + ' / ' + part.count,
            tx,
            ty + 23,
            w - (tx - x) - 3,
            22,
            n >= part.count ? 0x99e084 : 0xff8676,
        ).text!.size = 25;
    });
    label(recipe.name.slice(0, 21), 663, 260, 500, 29).text!.size = 30;
    label('消耗 ' + recipe.cost + ' 行动点', 663, 291, 350, 28, 0xced7c7).text!.size = 26;
    button('自动配料', 1015, 286, 130, 30, '重新匹配可用材料', () => select(recipeIndex));
    const make = () => {
        if (preferred && !sourceList?.includes(preferred)) return notify('指定材料已移动。');
        const error = craft(s, recipe, chosen, skills,preferred);
        if (error) return notify(error);
        preferred=undefined;
        if (recipe.id?.startsWith('undo/')) recipeIndex = -1;
        chosen = [];
        changed();
    };
    makeCurrent=make;
    action(add('x2_btn_confirm.png', 1170, 258, 126, 52), '确认制作', make);
    const yields=matchingYields(recipes,recipe,chosen);
    const current=yields.findIndex(entry=>entry.index===recipeIndex);
    if (current>=0 && yields.length>1) {
        for (const step of [-1,1]) {
            const next=yields[(current+step+yields.length)%yields.length];
            const entry=button(step<0?'‹ 上个结果':'下个结果 ›',step<0?666:1090,338,182,39,
                productList(recipes[next.index]).join('、'),()=>{
                    recipeIndex=next.index;
                    chosen=next.plan;
                    refresh();
                });
            entry.text!.size=24;
        }
        label((current+1)+' / '+yields.length,860,338,110,40).text!.size=24;
    }
    const outputs = productList(recipe);
    outputs.forEach((name, i) => {
        const cols = outputs.length > 3 ? 2 : 1;
        const w = 650 / cols,
            h = Math.floor(180 / Math.ceil(outputs.length / cols));
        const x = 660 + (i % cols) * w,
            y = 394 + Math.floor(i / cols) * h;
        const id = (recipe.temporary??recipe.preview)?.split(',')[i]?.split('x')[0] ?? recipe.output;
        const item = icon(id, x + 4, y + 3, Math.min(140, h - 6), h - 6);
        if (item) action(item, name, make);
        const offset = Math.min(140, h - 6) + 10;
        label(name, x + offset, y + Math.max(0, (h - 48) / 2), w - offset - 5, h - 3, 0xd6e5d0).text!.size =
            27;
    });
}
function deathSummary(s:World,title:string) {
    const hours=s.turn-1+(s.combatSeconds??0)/3600;
    const stats='生存 '+hours.toFixed(2)+' 小时 · 探索 '+s.seen.length+' 格 · 现金 $'+s.plot.money.toFixed(2);
    const states=statusRows(s,'bDisplayGameOver').map(row=>row.name);
    states.push('健康 '+Math.round(s.health)+' · 血量 '+Math.round(s.blood)+' · 免疫 '+Math.round(s.immunity));
    const log=[...s.plot.messages];
    if (s.message && !log.at(-1)?.endsWith(s.message)) log.push(s.message);
    return [title,stats,'','身体状态',...states,...s.wounds.map(w=>w.site+' 伤口'),'','冒险日志',...log].join('\n');
}
function showDeath(s:World,title:string) {
    localStorage.removeItem(saveKey);
    music.pause();
    score('death',music.volume);
    const report=deathSummary(s,title);
    modal(report);
    portrait(s,dialog.querySelector('p')!);
    const copy=document.createElement('button');
    copy.type='button';copy.textContent='复制结算与日志';
    copy.onclick=async()=>{
        try {
            await navigator.clipboard.writeText(report);
            copy.textContent='已复制';
        } catch {
            const area=document.createElement('textarea');
            area.value=report;
            copy.after(area);area.select();
            copy.disabled=true;
            if (document.execCommand('copy')) {area.remove();copy.textContent='已复制';}
            else copy.textContent='请手动复制下方文本';
        }
    };
    dialog.querySelector('p')!.before(copy);
    dialog.onclose=()=>{copy.nextElementSibling?.matches('textarea') && copy.nextElementSibling.remove();copy.remove();audio();};
}
// Attack cue names in attackmodes.xml do not all have exported MP3s.
let effectsContext:AudioContext|undefined;
function attackSound(name:string) {
    if (!sound.volume) return;
    const tones:Record<string,number>={cueBow:420,cueRifle:82,cuePistol:145,cueLaser:1200,cueBlade:720,
        cueClub:95,cuePunch:130,cueThrow:300,cueClaws:540,cueGrasp:200,cueBite:250,cueChoke:68};
    const ctx=effectsContext??=new AudioContext(),start=ctx.currentTime;
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type=/Rifle|Pistol|Blade|Claws/.test(name)?'sawtooth':'triangle';
    osc.frequency.setValueAtTime(tones[name]??180,start);
    osc.frequency.exponentialRampToValueAtTime(40,start+0.14);
    gain.gain.setValueAtTime(sound.volume*0.18,start);
    gain.gain.exponentialRampToValueAtTime(0.0001,start+0.17);
    osc.connect(gain).connect(ctx.destination);
    osc.start();osc.stop(start+0.18);
}
function fightTurn() {
    const s = game.world;
    if (!s.fight?.choice) return notify('请先选择行动。');
    const kind = s.fight.kind===8 ? 8 : s.fight.kind === 2 ? 2 : 1;
    const foeName = s.fight.name ?? species[kind].name;
    const hour=s.turn;
    const choice=s.fight.choice;
    const hp=s.fight.hp;
    const soundId=activeMode(s).sound;
    const talk=resolve(s, game.skills);
    if (soundId && ['33','41','47','48','49','51'].includes(choice)) attackSound(soundId);
    else if (['41','48','51'].includes(choice)) cue('shot');
    else if ((s.fight?.hp??hp)<hp || s.message.includes('倒下了')) cue('hit');
    if (s.turn!==hour) expirePlotConditions(s);
    syncPlotEffects();
    if (s.plot.ending) return;
    if (!s.health) {
        if (settings.autosave) save();
        go('menu2');
        showDeath(s,'你在与' + foeName + '的战斗中死亡。');
        return;
    }
    if (!s.fight) {
        const story=(talk && talkTo(s,talk)) || beginPlace(s);
        return story ? showPlace(story) : go('map2');
    }
    changed();
}
function battle() {
    const s = game.world,
        f = s.fight!;
    const profile = species[f.kind===8 ? 8 : f.kind === 2 ? 2 : 1];
    const rival = { ...profile, name: f.name ?? profile.name, image: f.image ?? profile.image };
    const actor = f.kind === 2 ? s.roamers?.find(a => a.kind === 2 && (f.uid ? a.uid === f.uid : key(a.home) === f.home)) : undefined;
    const attackName = f.kind === 2 ? (npcShot(actor,f.range)?.name ?? actor?.attack?.name ?? foeAttack(2, actor?.pack).name) : rival.wield;
    survival();
    const options = moves(f, s, game.skills);
    const info = (id: string) =>
        id==='reload' ? {name:'装填一发',image:'x2_ItmEncTime.png'} : id === 'wait' ? { name: '等待', image: 'x2_ItmEncTime.png' } : items.get('90.' + id)!;
    const shot=rangedMode(s);
    const activeWeapon=activeMode(s).name;
    const tier=(v:number)=>v<0.33?'低':v<0.66?'中':'高';
    const title = f.choice==='41' && shot ? shot.name : f.choice ? info(f.choice).name : '战斗';
    const fields: Record<number, string> = {
        6: '行动点: ' + s.ap.toFixed(2) + '/4',
        62: '= ' + activeWeapon,
        74: '目前所选的应对行动:\n' + title,
        85: title + '\n\n\n' + (f.cover ? '有' : '无') + '\n?\n' + activeWeapon,
        86: (f.down?'倒地 ':f.hidden?'潜行 ':'状态: ')+'健康 ' + s.health + '\n' + (f.ambush ? '伏击机会' : '精神 ' + Math.round(s.energy)),
        90: f.visible ? rival.name : '?',
        92: f.visible ? f.last + '\n\n\n'+(f.enemyCover?tier(f.coverLevel??0):'无')+'\n是\n' + attackName : '\n\n\n?\n否\n?',
        93: f.visible ? (f.prone?'倒地 ':f.blinded?'视力受损 ':f.yielding?'请求投降 ':'状态: ')+'健康 ' + f.hp + (f.morale === undefined ? '' : f.morale < 0 ? '  怯战' : '  好战') : '状态: ?',
        98: (f.visible ? f.range : '?') + '\n\n'+tier(f.coverLevel??0)+'\n'+((f.terrainRisk??0)<0.33?'平坦':(f.terrainRisk??0)<0.66?'艰难':'险恶'),
    };
    for (const e of frame.elements) {
        if (e.order === 96) e.tile = terrainCode(s);
        if (e.text && fields[e.order] !== undefined) e.text.value = fields[e.order];
        if (e.order === 89 && f.visible) {
            const injuries=actor?.injuries ?? s.dogs.find(d=>d.home===f.home)?.injuries;
            if (injuries) {
                const detail=Object.entries(injuries).filter(([,w])=>w.cut+w.blunt>0)
                    .map(([site,w])=>site+' · '+(w.cut?'割伤':'挫伤')+(w.bandaged?' 已包扎':'')).join('\n');
                if (detail) { e.solid=true; action(e,detail,()=>notify(detail)); }
            }
            e.image = rival.image;
            e.scaleImage = true;
        }
        if (e.order === 62 && attackOptions(s).length>1) {
            e.solid=true;
            action(e,'点击或按 O/L 切换攻击方式，M 切换弹种',()=>{if (cycleAttack(s,1)) changed();});
        }
        if (e.order === 77) action(e, '确认行动', fightTurn);
    }
    let x = 67, rowY = 362;
    for (const id of options) {
        const selected = f.choice === id;
        const item = info(id);
        const image = id === '37' ? 'x2_ItmEncFleeBlind.png' : item.image;
        const e = add(image, selected ? 529 : x, selected ? 362 : rowY, 60, 60);
        e.solid = e.scaleImage = true;
        const choose = () => {
            f.choice = selected ? '' : id;
            changed();
        };
        action(e, id==='41' && shot ? shot.name + ' · 射程 ' + shot.range : moveRows.get(id)?.strPopUp || item.name, choose, (dx, dy) => {
            if (dy >= 362 && dy < 602 && (selected ? dx >= 67 && dx < 507 : dx >= 529 && dx < 969))
                choose();
        });
        if (!selected && (x += 60) > 447) { x = 67; rowY += 60; }
    }
    label('第 ' + f.round + ' 轮   ' + (f.recovering?'恢复中 · ':'') + (actor && f.visible ? affiliation(s,actor)+' · ':'') + s.message, 68, 656, 860, 60, 0xffb476).camera = 1;
    if (f.ambush && f.round===1 && !f.choseRange) {
        for (const [id,title,x] of [[740,'近距离伏击',540],[741,'远距离伏击',738]] as const) {
            const button=label(title,x,476,188,44,0xffcc77);
            button.solid=true;
            button.background='#354339';
            action(button,title,()=>{
                if (f.choseRange) return;
                applyCondition(s,id);
                for (const pair of [f,...f.others??[]]) pair.choseRange=true;
                f.choice='';
                changed();
            });
        }
    }
    if (f.others?.length) {
        for (const previous of [true,false]) {
            const button=label(previous?'‹ 上一目标':'下一目标 ›',previous?540:738,542,188,46,0xffcc77);
            button.solid=true;
            button.background='#354339';
            action(button,'切换交战目标 · 共 '+(1+f.others.length)+' 名',()=>{switchOpponent(s,previous);changed();});
        }
    }
    label('Enter 确认 · X 换手 · O/L 攻击方式 · F1 帮助', 68, 722, 850, 38).camera = 1;
}
let selectedWound: World['wounds'][number]|undefined;
function useMedicine(list:Stack[], item:Stack, target?:World['wounds'][number]) {
    if (!list.includes(item)) return;
    if (item.id==='55.2') {
        if (!target) return notify('请选择伤口');
        const error=useItem(game.world,item,list,target);
        if (error) return notify(error);
        return changed();
    }
    const error=treat(game.world,item.id,target);
    if (error) return notify(error);
    consumeUnits(item,1);
    if (!item.n) list.splice(list.indexOf(item),1);
    cue('cloth');
    changed();
}

function medicalPanel() {
    const s = game.world;
    const bars: Record<number, number> = { 82: s.blood, 87: s.immunity, 92: Math.max(0,100 - pain(s)) };
    for (const e of frame.elements) {
        if (e.order in bars) {
            e.width = Math.max(1, Math.round(0.59 * bars[e.order]));
            if (!bars[e.order]) e.alpha = 0;
        }
    }
    for (const w of s.wounds.filter(fracture)) {
        const hidden = w.site === '左臂' ? [67,68] : w.site === '右臂' ? [69,70] : [];
        for (const e of frame.elements) if (hidden.includes(e.order)) e.alpha = 0;
    }
    if (!selectedWound || !s.wounds.includes(selectedWound)) selectedWound=undefined;
    const targets=new Map<number,World['wounds'][number]>();
    function dropMedicine(list:Stack[],item:Stack,x:number,y:number) {
        const target=[...targets].find(([top])=>x>=1136 && y>=top && y<top+(compact?21:28))?.[1];
        if (target) useMedicine(list,item,target);
        else notify('拖到右侧对应伤口上。');
    }
    const compact = s.wounds.length >= 4;
    let y = 80;
    function line(value: string, color = 0xeeeeee) {
        const row = label(value, 1136, y, 222, 27, color);
        row.text!.size = compact ? 19 : 25;
        y += compact ? 21 : 28;
        return row;
    }
    for (const w of s.wounds) {
        const prefix = woundSlots.find(slot => slot[1] === w.site)?.[2] ?? (w.site === '胸部' ? 'LCC' : 'UAC');
        const layers: string[] = [];
        const grade = (v:number) => v >= 0.67 ? 'Severe' : v >= 0.33 ? '' : 'Mild';
        if (w.blunt) layers.push('Bruise' + (bone(w.site) ? grade(w.blunt) : w.blunt >= 0.5 ? 'Severe' : ''));
        if (!bone(w.site)) {
            if (w.cut) layers.push('Cut' + grade(w.cut));
            if (!w.dressed && w.bleed > 0) layers.push('Blood' + grade(w.bleed));
            if (w.infection >= 0.1) layers.push('Infect');
        }
        for (const layer of layers) {
            const overlay=add('x2_Wound' + prefix + layer + '.png',418,48,484,564);
            if (prefix === 'LAC' ? w.site.startsWith('左') : w.site.startsWith('右'))
                overlay.screen=[-1,0,0,1,902,48];
        }
        const status = fracture(w) ? (w.splinted ? '骨折已固定' : '骨折') :
            w.dressed ? '已包扎' : w.bleed > 0 ? '出血' : w.cut ? '划伤' : '挫伤';
        const lodged=w.embedded?.[0];
        if (lodged) {
            const button=line(w.site+' · 取出异物',0xffcc77);
            button.solid=true;
            action(button,'取出'+kinds[lodged.id].name+'并放到地面',()=>{extractProjectile(s,w);changed();});
            if (!w.cut && !w.blunt) continue;
        }
        targets.set(y,w);
        const entry=line(w.site + ' ' + status + (compact && w.infection >= 0.1 ? '感染 ' : ' ') + Math.ceil(Math.max(w.cut,w.blunt ?? 0)*100) + '%',
            w.dressed || w.splinted ? 0x98cf84 : 0xff764c);
        entry.solid=true;
        if (selectedWound===w) entry.background='#335b46';
        action(entry,'点击选择部位，再点击药品 · 右键拆除包扎或夹板',()=>{
            selectedWound=selectedWound===w?undefined:w;refresh();
        });
        actions.get(entry)!.context=()=>{
            if (!w.dressing && !w.splint) return notify('没有可拆除的物品。');
            const removed=w.dressing??w.splint!;
            if (w.dressing) {delete w.dressing; w.dressed=false;w.bleed=w.cut;}
            else {delete w.splint;w.splinted=false;}
            leaveLoot(s,tileKey(s),[removed]);
            if (!w.cut && !w.blunt && !w.dressing && !w.splint && !w.embedded?.length)
                s.wounds.splice(s.wounds.indexOf(w),1);
            changed();
        };
        if (!compact && w.infection >= 0.1) line(w.site + '感染', 0xffad45);
    }
    if (s.dirtyWater || s.toxicWater) line('饮水风险待观察', 0xffad45);
    if (s.diarrhea) line('腹泻 ' + s.diarrhea + 'h', 0xffad45);
    if (s.cholera) line('霍乱 ' + s.cholera + 'h', 0xffad45);
    if (s.enteritisLate) line('肠胃炎Ⅱ ' + s.enteritisLate + 'h', 0xffad45);
    if (s.poisonLate) line('中毒Ⅱ ' + s.poisonLate + 'h', 0xffad45);
    if (s.enteritis) line('肠胃炎 ' + s.enteritis + 'h', 0xffad45);
    if (s.poison) line('食物中毒 ' + s.poison + 'h', 0xff764c);
    if (s.antibiotic) line('增强免疫力 ' + s.antibiotic + 'h', 0x98cf84);
    if (s.vomiting) line('呕吐 ' + s.vomiting + 'h', 0xffad45);
    if (s.choleraLate) line('霍乱Ⅱ ' + s.choleraLate + 'h', 0xffad45);
    if (s.choleraSevere) line('霍乱Ⅲ ' + s.choleraSevere + 'h', 0xffad45);
    if (s.poisonSevere) line('中毒Ⅲ ' + s.poisonSevere + 'h', 0xffad45);
    if (s.severePain) line('剧烈腹痛 ' + s.severePain + 'h', 0xffad45);
    if (s.abdominalPain) line('腹痛 ' + s.abdominalPain + 'h', 0xffad45);
    const disabled=(['左臂','右臂','左腿','右腿'] as const).filter(limb=>disabledLimb(s,limb));
    if (disabled.length) line('行动受限 · '+disabled.join('、'),0xff764c);
    for (const [id,name] of [[840,'抗凝'],[849,'失眠'],[850,'食欲增加'],[606,'眩晕'],[294,'头痛']] as const)
        if (s.plot.flags[id]>s.turn) line(name+' '+(s.plot.flags[id]-s.turn)+'h',0xffad45);
    for (const effect of statusRows(s).slice(0,Math.max(0,Math.floor((490-y)/28)))) line(effect.name,effect.color);
    if (s.fading) line('止痛药效消退 ' + s.fading + 'h', 0xffad45);
    if (s.analgesic) line('止痛 ' + s.analgesic + 'h', 0x98cf84);
    if (painStage(pain(s)) || s.blood < 33) line(unconscious(s) ? '休克，失去意识' : '行动受限', 0xff764c);
    const treatment = s.wounds.length ? { ...remedies,'55.2':'净水片消毒', '98.1': '清洗伤口','98.8':'酒精消毒' } : remedies;
    for (const [id, name] of Object.entries(treatment)) {
        const list = s.pack.some(a => a.id === id) ? s.pack : ground(s);
        const item = list.find(a => a.id === id);
        if (!item) continue;
        const row = line(name + ' ×' + quantity(s, id), 0xffcc77);
        row.solid = true;
        row.background = '#333333';
        action(row, '点击使用或拖到伤口 · ' + name, () => useMedicine(list,item,selectedWound),(x,y)=>dropMedicine(list,item,x,y));
    }
    for (const item of ground(s)) {
        const k = kinds[item.id];
        const e = add(k.image, 65 + item.x * 20, 39 + item.y * 20, footprint(item).w*20, footprint(item).h*20);
        e.turns=item.turns;
        e.scaleImage = e.solid = true;
        action(e, k.name + ' ×' + item.n, () =>
            item.id in treatment ? useMedicine(ground(s),item,selectedWound) : go('bag'),item.id in treatment ? (x,y)=>dropMedicine(ground(s),item,x,y):undefined);
    }
}
async function world() {
    const s = game.world;
    survival();
    const hurt = s.wounds.some(w => !w.dressed && w.bleed > 0);
    for (const e of frame.elements)
        if (e.text?.value.startsWith('行动点:')) e.text.value = '行动点: ' + s.ap.toFixed(2) + '/4';
    if (scene === 'map2' || scene === 'minimap') landscape(scene === 'minimap');
    if ((scene==='map2'||scene==='minimap') && navigation(s)) {
        const gps=label('GPS  '+s.x+' / '+s.y,1100,20,232,38);
        gps.background='#263e35';
    }
    if (scene === 'bag') {
        inventory();
        if (shopAt(s)?.buys) {
            const link=label('  交易  $'+s.plot.money.toFixed(2),485,15,350,44,0xffd079);
            link.solid=true; link.background='#35463b'; link.text!.size=26;
            action(link,'打开交易面板',()=>{openMarket();changed();});
        }
    }
    if (scene === 'vehicle') cargoPanel();
    const mode=activeMode(s);
    if(mode.image) {
        const icon=add(mode.image,954,633,38,38);
        icon.scaleImage=true;
        action(icon,mode.name+' · 切换攻击方式',()=>{if(cycleAttack(s,1))changed()});
    }
    for (const e of frame.elements) if (e.text?.value === '= 拳头') e.text.value = '= ' + activeMode(s).name;
    if (scene === 'body') medicalPanel();
    if (scene === 'traits') skillGrid();
    if (scene === 'craft') await crafting();
    label(
        s.message || (hurt ? '你破窗逃出，胸部被划伤。' : '你已离开冷冻机构。'),
        68,
        657,
        850,
        50,
        hurt ? 0xff5d37 : 0xffffff,
    ).camera = 1;
    const { hour, air, weather } = sky(s);
    const warmth = label(hour + ':' + String(Math.floor((s.combatSeconds ?? 0) / 60)).padStart(2,'0') + '  ' + weather + ' ' + Math.round((air - 32) / 1.8) +
        '℃   体温 ' + ((s.core - 32) / 1.8).toFixed(1) + '℃   ' + thermalState(s.core) +
        (s.fires[tileKey(s)] ? '   营火 ' + (s.fires[tileKey(s)] < 0.1 ? '5 分钟' : s.fires[tileKey(s)] + ' 小时') : ''), 68, 627, 850, 30, 0xffcc77);
    warmth.camera = 1;
    warmth.text!.size = 26;
    label(
        '第 ' +
            s.turn +
            ' 回合   饱腹 ' +
            Math.round(s.food) +
            '   水分 ' +
            Math.round(s.water) +
            '   精神 ' +
            Math.round(s.energy) +
            '   健康 ' +
            s.health +
            (s.plot.money?'   $'+s.plot.money.toFixed(2):'   R 营地'),
        68,
        724,
        850,
        36,
    ).camera = 1;
}
// GUIEscMenu scrolls two copies of each strip at different speeds.
const speeds: Record<string, number> = { Mtns: 0.2, Islands: 0.35, Mid: 0.5, Trees: 0.7, Grass: 1 };
let strips: { sprite: Sprite; speed: number; second: boolean }[] = [];
let distance = 0;
function scroll(dt: number) {
    distance = (distance + dt * 0.015) % 27200;
    for (const { sprite, speed, second } of strips) {
        sprite.x = (Math.floor(distance * speed) % 1360) - (second ? 1360 : 0);
    }
}
async function refresh() {
    app.stop();
    strips = [];
    busy = true;
    clearInput();
    clearTimeout(timer);
    screen.textContent = '';
    try {
        frame = structuredClone(LAYOUTS[scene]);
        actions = new Map();
        if (!market) controls();
        if (market) shopPanel(market);
        else if (scene === 'new2') skillGrid();
        else if (scene === 'cryo') await encounter();
        else if (scene === 'battle') battle();
        else if (scene.startsWith('forest')) await searchPanel();
        else if (Object.values(panels).includes(scene)) await world();
        if (incapacitated()) {
            actions.clear();
            const row = label('失去意识 · 点击等待或按空格', 475, 295, 535, 54, 0xffad45);
            row.solid=true;
            row.background='#222222';
            action(row,'等待',waitForRecovery);
        }
        frame.elements.forEach((e, i) => {
            if (!frame.maps?.length) e.order = i;
        });
        const sprites = new Map<Draw, Sprite>();
        await draw(scene, frame, 'live', sprites);
        await bind(actions, sprites);
        overlay(app.canvas as HTMLCanvasElement,scene,game.world,cameras[0]);
        for (const [e, sprite] of sprites) {
            const layer = e.image?.match(/^titleScroll(.*)\.png$/)?.[1];
            if (layer && speeds[layer]) strips.push({ sprite, speed: speeds[layer], second: e.x < 0 });
        }
        if (strips.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) app.start();
        updateMode();
        app.canvas.dataset.scene = scene;
        app.canvas.dataset.revision = String(++revision);
        app.canvas.dataset.event = String(game.event);
        busy = false;
    } catch (err) {
        fail(err);
    }
}
function fail(err: unknown) {
    clearTimeout(timer);
    console.error(err);
    screen.textContent = '加载失败：' + String(err);
}
async function start() {
    await Promise.all([
        initData(),
        app.init({
            width: 1360,
            height: 768,
            autoStart: false,
            preference: 'webgl',
            resolution: 1,
            background: 0,
            preserveDrawingBuffer: true,
        }),
    ]);
    for (const slot of slots) {
        const item = [...items.values()].find((t) => t.image === slot.image);
        if (!item) throw Error('缺少物品 ' + slot.image);
        roster.set(item.id, slot);
    }
    app.ticker.add((t) => scroll(t.deltaMS));
    document.body.append(app.canvas);
    input((x,y)=>{
        if (busy || market || incapacitated() || !['map2','minimap'].includes(scene)) return;
        if (x<90 || x>1250 || y<48 || y>624) return;
        const s=game.world,mini=scene==='minimap',scale=mini?mapScale:1;
        const target=nearby(s,mini,game.skills,scale,cameras[+mini]).find(t=>{
            const dx=Math.abs((x-760)/scale-t.dx),dy=Math.abs((y-300)/scale-t.dy);
            return dy<=20 && dx+dy<=50;
        });
        if (!target) return;
        const pos=key(target);
        markCamp(s,pos);
        s.message=(s.campMarkers[pos]?'标记营地 ':'取消营地标记 ')+pos;
        changed();
    });
    resize();
    window.onresize=()=>{resize();align()};
    app.canvas.addEventListener('wheel',(e:WheelEvent)=>{
        if(scene==='map2'&&!dialog.open&&!e.buttons)scrollLog(-Math.sign(e.deltaY));
    });
    app.canvas.addEventListener('pointerdown', () => {
        audio();
        if (sound.volume) {
            sound.currentTime = 0;
            sound.play().catch(() => {});
        }
    });
    const hint=document.createElement('span');
    hint.id='item-mode';
    hint.hidden=true;
    hint.style.cssText='position:fixed;bottom:1%;left:50%;transform:translateX(-50%);padding:4px 10px;background:#15201deb;color:#ffe4a2;pointer-events:none;font:14px sans-serif;white-space:nowrap';
    document.body.append(hint);
    window.addEventListener('keyup',e=>{
        if (heldMode && heldMode===e.key) {heldMode='';updateMode();}
    });
    window.addEventListener('blur',()=>{heldMode='';updateMode();});
    window.addEventListener('keydown', (e) => {
        if (busy || dialog.open || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
        if(e.key===' '&&restTimer){e.preventDefault();stopSleep();return notify('停止歇息')}
        if(scene==='map2'||scene==='minimap'){
            const pan=cameras[+(scene==='minimap')];
            if(cityOpen&&e.key==='Escape'){cityOpen=false;return refresh()}
            const arrows:Record<string,number[]>={ArrowLeft:[-80,0],ArrowRight:[80,0],ArrowUp:[0,-60],ArrowDown:[0,60],Home:[-pan.x,-pan.y]};
            if(!e.shiftKey && ['w','a','s','d'].includes(e.key.toLowerCase())){
                const direction=({w:'ArrowUp',s:'ArrowDown',a:'ArrowLeft',d:'ArrowRight'} as Record<string,string>)[e.key.toLowerCase()];
                if(cityOpen || !shortcuts[e.key.toLowerCase()])arrows[e.key]=arrows[direction];
            }
            if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();return scrollLog(e.key==='PageUp'?1:-1)}
            if(arrows[e.key]){
                e.preventDefault();
                const [x,y]=arrows[e.key];
                if(cityOpen){cityX=Math.max(0,Math.min(620,cityX+x));cityY=Math.max(0,Math.min(490,cityY+y))}
                else {pan.x+=x;pan.y+=y}
                return refresh();
            }
        }
        if(!incapacitated()&&!market&&e.key===' '&&['battle','new2','cryo','craft'].includes(scene)){
            e.preventDefault();
            if(scene==='battle')return fightTurn();
            if(scene==='craft'){
                if(chosen.length)return makeCurrent?.();
                recipeIndex=-1;preferred=undefined;return refresh();
            }
            return confirmChoice();
        }
        if(e.key==='F1'&&!e.shiftKey){e.preventDefault();if(scene!=='menu2')go(scene==='pause'?game.scene:'pause');return}
        if (incapacitated()) {
            if (e.key === ' ') { e.preventDefault(); waitForRecovery(); }
            else if (e.key === 'Escape') go('pause');
            return;
        }
        if (market) {
            if (e.key==='Escape' || e.key.toLowerCase()==='q') closeMarket();
            return;
        }
        if (scene==='bag' && ['1','2','3'].includes(e.key)) {
            if (e.key==='1') takeMode=!takeMode;
            else heldMode=e.key;
            updateMode();
            return;
        }
        if (e.key==='F1') {
            e.preventDefault();
            modal('地图右键标记营地。背包 1 切换拾取/拖拽，按住 2 使用、3 删除。Shift+B 命名标记，小地图 +/- 缩放，J 查看消息。物品右键打开菜单，Shift 点击使用或装备，Ctrl 点击转移一个，拖动时 A/D 或滚轮旋转。绿色可放置，红色空间不足。\nX 换手，O/L 切换攻击方式，M 切换弹药，Enter 确认战斗。\n医疗页选中伤口后点药品，或拖到右侧伤口行。右键伤口可取下绷带或夹板。\nJ 查看日志，地图上按 B 标记当前位置。');
            return;
        }
        if (scene==='minimap' && ['+','=','-'].includes(e.key)) {
            mapScale=Math.max(0.125,Math.min(0.5,mapScale*(e.key==='-'?0.5:2)));
            return refresh();
        }
        if (e.key.toLowerCase()==='b' && ['map2','minimap'].includes(scene)) {
            const s=game.world, pos=tileKey(s);
            const markers=(s.plot.personalMarkers??={});
            if (e.shiftKey) {
                const name=window.prompt('地图标记名称（留空删除）',markers[pos]??'');
                if (name===null) return;
                if (name.trim()) markers[pos]=name.trim().slice(0,24); else delete markers[pos];
            } else if (markers[pos]) delete markers[pos]; else markers[pos]='★ '+pos;
            return changed();
        }
        if (e.key.toLowerCase()==='j' && ['map2','camp','bag','cryo'].includes(scene)) {
            const s=game.world;
            const log=(s.plot.history??[]).slice(-20).reverse().map(id=>encounters.get(id)?.title).filter(Boolean);
            const timers=[[817,'日租'],[823,'周租'],[828,'月租'],[640,'隔离'],[710,'隔离'],[89,'咖啡因'],[167,'醉酒']] as const;
            const active=timers.filter(([id])=>s.plot.flags[id]>s.turn)
                .map(([id,name])=>name+'剩余 '+(s.plot.flags[id]-s.turn)+' 小时');
            recordMessage(s.message);
            modal([...active,...(s.plot.messages??[]).slice().reverse(),'最近经历',...log.length?log:['暂无记录']].join('\n'));
            return;
        }
        if ((scene==='bag'||scene==='battle') && e.key.toLowerCase()==='x') {
            if (swapHands(game.world)) changed();
            return;
        }
        if (e.key === 'Escape') leave();
        else if (scene === 'cryo' && e.key.toLowerCase() === 'l') readEncounter();
        else if (['map2','battle','bag'].includes(scene) && ['o','l'].includes(e.key.toLowerCase())) {
            if (cycleAttack(game.world,e.key.toLowerCase()==='o'?1:-1)) {
                game.world.message='攻击方式 · '+activeMode(game.world).name;
                changed();
            }
            else notify('没有其他可用攻击方式。');
        }
        else if (scene === 'battle' && e.key.toLowerCase() === 'm') {
            if (cycleShot(game.world)) changed();
            else notify('没有其他可用弹种。');
        }
        else if (scene === 'battle' && e.key === 'Enter') fightTurn();
        else if (e.key === 'Enter' && ['new2', 'cryo'].includes(scene)) {
            // Do not let the same Enter activate the button of a newly opened dialog.
            e.preventDefault();
            confirmChoice();
        }
        else if (Object.values(panels).includes(scene)) {
            if (scene === 'map2' && e.key.toLowerCase() === 'e') return scavenge();
            if (scene === 'map2' && e.key === ' ') {
                e.preventDefault();
                return endTurn();
            }
            const target = shortcuts[e.key === 'Tab' ? 'Tab' : e.key.toLowerCase()];
            if (target) {
                e.preventDefault();
                openPanel(target);
            }
        }
    });
    document.addEventListener('fullscreenchange', () => {
        if (scene === 'options' && !busy) refresh();
    });
    if (craftLab) {
        const rows = await (await fetch('parity/catalog.json')).json();
        for (const row of rows) if (row.recipe && row.outputs.length) samples.set(row.id, row.ids);
        scene = game.scene = 'craft';
        recipeTab = true;
    }
    await refresh();
}
start().catch(fail);
