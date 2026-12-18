import { Application, Container, Graphics, Matrix, Sprite, Texture } from 'pixi.js';

type Transform = [number, number, number, number, number, number];
type Rect = {width:number; height:number; screen:Transform};
type Camera = Rect & { visible:boolean };
type Draw = Rect & {camera:number; image:string|null; argb?:string; alpha:number; order:number};
type Frame = {width:number; height:number; cameras:Camera[]; elements:Draw[]};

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

const textures = new Map<string,Promise<Texture>>();
function load(name:string) {
    if(!textures.has(name)){
        const img=new Image();
        img.src='../../img/'+encodeURIComponent(name);
        textures.set(name,img.decode().then(()=>Texture.from(img)));
    }
    return textures.get(name)!;
}

async function render(){
    const args=new URLSearchParams(location.search);
    const scene=args.get('scene')==='craft'?'craft':'menu';
    const layers=args.get('mode')!=='png';
    const frame:Frame=await (await fetch('samples/'+scene+'.json')).json();
    const app=new Application();
    await app.init({width:frame.width,height:frame.height,resolution:1,autoStart:false,
        antialias:false,preference:'webgl',preserveDrawingBuffer:true,background:0});
    document.body.append(app.canvas);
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
    const stats={png:0,raster:0,missing:0};
    const draws=frame.elements.filter(e=>frame.cameras[e.camera].visible && e.alpha>0);
    const assets=await Promise.all(draws.map(async e=>{
        if(layers && e.argb) return raster(e);
        if(!e.image) return null;
        const t=await load(e.image);
        return t.width===e.width && t.height===e.height ? t : null;
    }));
    draws.forEach((e,i)=>{
        const texture=assets[i];
        if(!texture){ stats.missing++; return; }
        texture.source.scaleMode='nearest';
        const s=new Sprite(texture);
        if(layers && e.argb) stats.raster++;
        else {stats.png++; s.alpha=e.alpha;}
        s.setFromMatrix(new Matrix(...e.screen));
        cameras[e.camera].addChild(s);
    });
    app.render();
    Object.assign(window,{stats});
}
render().catch(error=>{document.body.textContent=String(error); console.error(error);});
