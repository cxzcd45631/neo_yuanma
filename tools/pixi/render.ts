import {paintText, type Label} from './text';
import {panel} from './panels';
import { Application, Container, Graphics, Matrix, Sprite, Texture, Rectangle } from 'pixi.js';

type Transform = [number, number, number, number, number, number];
type Rect = {width:number; height:number; screen:Transform};
type Camera = Rect & { visible:boolean };
type Draw = Rect & {camera:number; image:string|null; argb?:string; alpha:number; order:number; text?:Label; frame:number; x:number};
type Frame = {width:number; height:number; cameras:Camera[]; elements:Draw[]; maps?:TileMap[]};

async function raster(e:Draw) {
    const bytes = Uint8Array.from(e.argb!.match(/../g)!, x=>parseInt(x,16));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const pixels = new Uint8ClampedArray(await new Response(stream).arrayBuffer());
    if (pixels.length !== e.width*e.height*4) throw Error('Invalid layer length '+e.order);
    for(let i=0;i<pixels.length;i+=4){
        const alpha=pixels[i];
        pixels[i]=pixels[i+1]; pixels[i+1]=pixels[i+2]; pixels[i+2]=pixels[i+3]; pixels[i+3]=alpha;
    }
    const canvas=document.createElement('canvas');
    canvas.width=e.width; canvas.height=e.height;
    canvas.getContext('2d')!.putImageData(new ImageData(pixels,e.width,e.height),0,0);
    return Texture.from(canvas);
}


type TileMap = {before:number; camera:number; image:string; screen:Transform;
    cells:{srcX:number;srcY:number;width:number;height:number;x:number;y:number}[]};
const images = new Map<string,Promise<HTMLImageElement>>();
function load(name:string) {
    if (!images.has(name)) {
        const img=new Image();
        img.src='../../img/'+encodeURIComponent(name);
        images.set(name,img.decode().then(()=>img));
    }
    return images.get(name)!;
}
const app=new Application();
const base='../layout/samples-fixed/';
const statusLine=document.querySelector('span')!;
const select=document.querySelector('select')!;
const args=new URLSearchParams(location.search);
const legacy=args.get('mode')==='layers'||args.get('mode')==='png';
const layers=args.get('mode')==='layers';
const frames = new Map<string,Texture>();
async function texture(name:string) {
    const img=await load(name);
    if(!frames.has(name)) {
        const t=Texture.from(img);
        t.source.scaleMode='nearest';
        frames.set(name,t);
    }
    return frames.get(name)!;
}
async function read<T>(path:string):Promise<T>{
    const res=await fetch(path);
    if(!res.ok) throw Error(path+' '+res.status);
    return res.json();
}
let disposable:Texture[]=[];
async function render(scene:string){
    const frame=await read<Frame>((legacy?'samples/':base)+scene+'.json');
    const stats={scene,png:0,raster:0,missing:0,text:0,generated:0,tiles:0,skipped:0,overflow:[] as number[]};
    for(const child of app.stage.removeChildren()) child.destroy({children:true});
    for(const t of disposable) t.destroy(true);
    disposable=[];
    const cameras=frame.cameras.map(cam=>{
        const group=new Container();
        group.visible=cam.visible;
        app.stage.addChild(group);
        const mask=new Graphics().rect(0,0,cam.width,cam.height).fill(0xffffff);
        mask.setFromMatrix(new Matrix(...cam.screen));
        app.stage.addChild(mask);
        group.mask=mask;
        return group;
    });
    const draws=frame.elements.filter(e=>frame.cameras[e.camera].visible && e.alpha>0);
    // Only one wound is visible in the captured medical panel. Other 484x564
    // composites are empty hit regions without exported bitmap data.
    const wound=scene==='body' ? draws.find(e=>!e.image && e.width===484) : null;
    const assets=await Promise.all(draws.map(async e=>{
        if(layers && e.argb) {
            stats.raster++;
            const t=await raster(e);
            disposable.push(t);
            return t;
        }
        if(e===wound) {
            const ctx=document.createElement('canvas').getContext('2d')!;
            ctx.canvas.width=e.width;ctx.canvas.height=e.height;
            for(const name of ['x2_WoundLCCCutMild.png','x2_WoundLCCBloodMild.png']){
                ctx.drawImage(await load(name),0,0);
            }
            stats.generated++;
            const t=Texture.from(ctx.canvas);
            disposable.push(t);
            return t;
        }
        if(e.image){
            const t=await texture(e.image);
            if(t.width===e.width && t.height===e.height){stats.png++;return t;}
            if(!legacy && t.width%e.width===0 && t.height===e.height){
                stats.png++;
                return new Texture({source:t.source,frame:new Rectangle(e.width*e.frame,0,e.width,e.height)});
            }
        }
        if(legacy){stats.missing++;return null;}
        const canvas=document.createElement('canvas');
        canvas.width=e.width;canvas.height=e.height;
        const ctx=canvas.getContext('2d')!;
        if(e.text){
            if(await paintText(ctx,e.text)) stats.overflow.push(e.order);
            stats.text++;
        }else if(await panel(ctx,scene,e.x,load)) stats.generated++;
        else {stats.skipped++;return null;}
        const t=Texture.from(canvas);
        disposable.push(t);
        return t;
    }));
    let index=0;
    // During the crafting transition all four icons still share the drag origin.
    // Pack them into the first row of the available-materials grid.
    const grid=scene==='craft' && !legacy ? draws.find(e=>e.width===400 && e.height===580) : null;
    let offset=0;
    for(const e of frame.elements){
        for(const map of frame.maps??[]){
            if(map.before!==e.order||!frame.cameras[map.camera].visible) continue;
            const atlas=await texture(map.image);
            const group=new Container();
            group.setFromMatrix(new Matrix(...map.screen));
            cameras[map.camera].addChild(group);
            for(const c of map.cells){
                const rect=new Rectangle(c.srcX,c.srcY,c.width,c.height);
                const tile=new Sprite(new Texture({source:atlas.source,frame:rect}));
                tile.position.set(c.x,c.y);
                group.addChild(tile);
                stats.tiles++;
            }
        }
        if(!frame.cameras[e.camera].visible||e.alpha<=0)continue;
        const t=assets[index++];
        if(!t)continue;
        t.source.scaleMode='nearest';
        const sprite=new Sprite(t);
        if(!(layers&&e.argb))sprite.alpha=e.alpha;
        sprite.setFromMatrix(new Matrix(...e.screen));
        if(grid && e.image?.startsWith('x2_Itm') && e.x===13){
            sprite.position.set(grid.screen[4]+offset,grid.screen[5]);
            offset+=e.width;
        }
        cameras[e.camera].addChild(sprite);
    }
    app.render();
    Object.assign(window,{stats});
    return stats;
}
function fail(error:unknown){document.body.textContent=String(error);console.error(error);}
async function start(){
    const names=legacy?{menu:'主菜单',craft:'制作'}:await read<Record<string,string>>(base+'scenes.json');
    for(const [id,title] of Object.entries(names)) select.add(new Option(title,id));
    const scene=args.get('scene')??(legacy?'menu':'new2');
    if(!Object.hasOwn(names,scene))throw Error('未知场景 '+scene);
    await app.init({width:1360,height:768,resolution:1,autoStart:false,
        antialias:false,preference:'webgl',preserveDrawingBuffer:true,background:0});
    document.body.append(app.canvas);
    select.value=scene;
    document.querySelector('nav')!.hidden=legacy||args.has('bare');
    async function show(){
        const controls=document.querySelectorAll('button,select');
        controls.forEach(c=>c.setAttribute('disabled',''));
        statusLine.textContent='加载中…';
        const id=select.value;
        await render(id);
        statusLine.textContent=(select.selectedIndex+1)+' / '+select.length;
        if(!legacy)history.replaceState(null,'','?scene='+id+(args.has('bare')?'&bare':''));
        controls.forEach(c=>c.removeAttribute('disabled'));
    }
    function step(n:number){
        if(select.disabled)return;
        select.selectedIndex=(select.selectedIndex+n+select.length)%select.length;
        show().catch(fail);
    }
    document.getElementById('prev')!.onclick=()=>step(-1);
    document.getElementById('next')!.onclick=()=>step(1);
    select.onchange=()=>show().catch(fail);
    document.onkeydown=e=>{
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
    };
    await show();
}
start().catch(fail);
