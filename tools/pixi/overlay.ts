import type {World} from './exploration';

// Screen-space effects follow the live canvas, including fullscreen and letterboxing.
const layer=document.createElement('div');
layer.style.cssText='position:fixed;overflow:hidden;pointer-events:none;z-index:2';
document.body.append(layer);
let view:HTMLCanvasElement;
export function align(){
    if(!view)return;
    const r=view.getBoundingClientRect();
    Object.assign(layer.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
}
function node(tag:string,x:number,y:number){
    const el=document.createElement(tag);
    el.style.cssText='position:absolute;left:'+x/13.6+'%;top:'+y/7.68+'%;';
    layer.append(el);
    return el;
}
export function fly(image:string,x:number,y:number,toX:number,toY:number){
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const el=node('img',x,y) as HTMLImageElement;
    el.src='../../img/'+image.replace(/^mirror:/,'');
    el.style.width='3%';
    el.animate([{transform:'none'},{transform:'translate('+((toX-x)*layer.clientWidth/1360)+'px,'+((toY-y)*layer.clientHeight/768)+'px) scale(.6)'}],220).onfinish=()=>el.remove();
}
let index=0,expanded=false,big=false;
type Point={x:number;y:number};
const queue:{message:string;at:Point}[]=[];
let center={x:0,y:0},offset={x:0,y:0};
function place(el:HTMLElement,at:Point){
    const dx=80*(2*(at.x-center.x)+(at.y&1)-(center.y&1))-offset.x;
    const dy=20*(at.y-center.y)-offset.y;
    el.style.left=(490+dx)/13.6+'%';
    el.style.top=(248+dy)/7.68+'%';
}
let playing=false;
function float(){
    if(playing||!queue.length)return;
    playing=true;
    const {message,at}=queue.shift()!;
    const el=node('span',490,248);
    el.dataset.hex=JSON.stringify(at);
    place(el,at);
    el.style.cssText+='width:40%;text-align:center;color:#ffe6ac;text-shadow:1px 1px black';
    el.textContent=message;
    el.style.color=/失去|伤|无法|危险|不足/.test(message)?'#ff9575':'#d2efaf';
    el.animate([{opacity:1},{opacity:0,transform:'translateY(-48px)'}],1650).onfinish=()=>{
        el.remove();playing=false;float();
    };
}
export function enqueue(message:string,{x,y}:Point){queue.push({message,at:{x,y}});if(queue.length>5)queue.shift();float();}
let update=()=>{};
export function scrollLog(n:number){index=Math.max(0,index+n);update();}
export function overlay(canvas:HTMLCanvasElement,scene:string,s:World,pan:Point){
    center={x:s.x,y:s.y};offset=pan;
    layer.querySelectorAll<HTMLElement>('span[data-hex]').forEach(el=>place(el,JSON.parse(el.dataset.hex!)));
    view=canvas;align();
    layer.querySelectorAll('section,i').forEach(el=>el.remove());
    if(scene!=='map2'){queue.length=0;layer.querySelectorAll('span').forEach(el=>el.remove());return;}
    if(s.cloud===2 && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        const snow=s.front<=32;
        for(let i=0;i<65;i++){
            const drop=node('i',95+(i*173)%1150,55);
            drop.style.cssText+='background:#d6edff88;width:'+(snow?3:1)+'px;height:'+(snow?3:12)+'px';
            const duration=snow?4300:870;
            drop.animate([{transform:'none'},{transform:'translate(-22px,'+layer.clientHeight*.71+'px)'}],
                {iterations:Infinity,duration,delay:-duration*i/65});
        }
    }
    const panel=node('section',75,0);
    panel.style.cssText+='top:auto;bottom:5%;background:#111c19dd;color:#e2ead7;width:48%;padding:3px 6px;pointer-events:auto';
    const toggle=document.createElement('button'),font=document.createElement('button'),body=document.createElement('div');
    panel.append(toggle,font,body);
    update=()=>{
        const log=s.plot.messages??[],rows=expanded?9:1;
        index=Math.min(index,Math.max(0,log.length-rows));
        body.style.cssText='white-space:pre-line;overflow:hidden;font-size:'+(big?17:13)+'px';
        body.textContent=log.slice(Math.max(0,log.length-index-rows),log.length-index).map(v=>v.replace(/\s+/g,' ')).join('\n');
        toggle.textContent=expanded?'收起':'消息';font.textContent=big?'小字':'大字';
    };
    toggle.onclick=()=>{expanded=!expanded;if(!expanded)index=0;update();toggle.blur()};
    font.onclick=()=>{big=!big;update();font.blur()};
    panel.onwheel=e=>{e.preventDefault();scrollLog(Math.sign(-e.deltaY))};
    update();
}
