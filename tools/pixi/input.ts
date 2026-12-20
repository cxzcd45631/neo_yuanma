import { app, load, texture, type Draw } from './engine';
import { Point, Sprite, Texture } from 'pixi.js';

declare const BUTTONS: string[];
const buttons = new Set(BUTTONS);
const masks = new Map<string, Uint8ClampedArray>();
const tip = document.querySelector('aside')!;
type Action = { hover?:()=>void; preview?:(x:number,y:number,rotation:number)=>boolean|undefined; context?:()=>void; tip: string; run: (shift: boolean, ctrl: boolean) => void; drop?: (x: number, y: number, rotation:number) => void };
export type Actions = Map<Draw, Action>;
type Target = {
    rotatable?:boolean;
    sprite: Sprite;
    action: Action;
    normal: Texture;
    hover: Texture;
    down: Texture;
    mask?: Uint8ClampedArray;
    threshold: number;
    hex: boolean;
};
let targets: Target[] = [];
let hover: Target | undefined, pressed: Target | undefined;
let start = new Point();
let ghost: Sprite | undefined;
const cursor = new Point();

export function clearInput() {
    targets = [];
    hover = pressed = undefined;
    tip.textContent = '';
    app.canvas.style.cursor = '';
    ghost?.destroy();
    ghost = undefined;
}
export async function bind(actions: Actions, sprites: Map<Draw, Sprite>) {
    const list = [...actions].filter(([e]) => sprites.has(e)).sort(([a], [b]) => b.order - a.order);
    targets = await Promise.all(
        list.map(async ([e, action]) => {
            const sprite = sprites.get(e)!;
            const normal = sprite.texture;
            const name = e.image ?? 'blank.png';
            const stem = name.replace(/(_off|_on)?\.png$/, '');
            const variant = (suffix: string) =>
                buttons.has(stem + suffix) ? texture(stem + suffix) : normal;
            if (!masks.has(name)) {
                const image = await load(name);
                const c = document.createElement('canvas');
                c.width = image.width;
                c.height = image.height;
                const ctx = c.getContext('2d')!;
                ctx.drawImage(image, 0, 0);
                masks.set(name, ctx.getImageData(0, 0, c.width, c.height).data);
            }
            return {
                rotatable:e.rotatable,
                sprite,
                action,
                normal,
                hover: await variant('_on.png'),
                down: await variant('_dn.png'),
                mask: e.solid ? undefined : masks.get(name),
                hex: name === 'HexHilight.png',
                threshold: e.button?.threshold || 1,
            };
        }),
    );
}
function hit() {
    return targets.find((t) => {
        const p = t.sprite.toLocal(cursor);
        const x = Math.floor(p.x),
            y = Math.floor(p.y);
        if (x < 0 || y < 0 || x >= t.normal.width || y >= t.normal.height) return false;
        if (t.hex) return Math.abs(y - 46) <= 20 && Math.abs(x - 50) + Math.abs(y - 46) <= 50;
        return !t.mask || t.mask[(y * t.normal.width + x) * 4 + 3] >= t.threshold;
    });
}
function paint(t: Target) {
    const active = pressed === t && t === hover;
    if (t.hex) t.sprite.alpha = hover === t ? 1 : 0.001;
    t.sprite.texture = active ? t.down : hover === t ? t.hover : t.normal;
    t.sprite.tint = active ? 0xaaaaaa : hover === t && t.hover === t.normal ? 0xbfe9bb : 0xffffff;
}
export function input(mapContext?:(x:number,y:number)=>void) {
    const canvas = app.canvas as HTMLCanvasElement;
    let rotation=0;
    function rotate(delta:number,e:Event) {
        if (!ghost || !pressed?.action.drop || !pressed.rotatable) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        rotation=(rotation+delta+4)%4;
        ghost.angle=pressed.sprite.angle+90*rotation;
        preview();
        app.render();
    }
    window.addEventListener('keydown',e=>{
        if (['a','ArrowLeft','A'].includes(e.key)) rotate(-1,e);
        if (['d','ArrowRight','D'].includes(e.key)) rotate(1,e);
    },true);
    canvas.addEventListener('wheel',e=>rotate(Math.sign(e.deltaY),e),{passive:false});
    function preview() {
        if (!ghost) return;
        const ok=pressed?.action.preview?.(cursor.x,cursor.y,rotation);
        ghost.tint=ok===undefined?0xffffff:ok?0x85ff85:0xff7777;
    }
    function move(e: PointerEvent) {
        const box = canvas.getBoundingClientRect();
        cursor.set(
            ((e.clientX - box.left) * 1360) / box.width,
            ((e.clientY - box.top) * 768) / box.height,
        );
        const next = hit();
        if (!(canvas.dataset.scene==='bag' && canvas.dataset.itemMode!=='拖拽') && pressed?.action.drop && !ghost && Math.hypot(cursor.x - start.x, cursor.y - start.y) > 6) {
            ghost = new Sprite(pressed.normal);
            rotation=0;
            ghost.angle=pressed.sprite.angle;
            ghost.scale.copyFrom(pressed.sprite.scale);
            ghost.anchor.set(0.5);
            ghost.alpha = 0.8;
            app.stage.addChild(ghost);
        }
        if (ghost) {ghost.position.copyFrom(cursor);preview();}
        const last = hover;
        hover = next;
        if (last!==next && !ghost) next?.action.hover?.();
        if (last !== next || ghost) {
            if (last) paint(last);
            if (next) paint(next);
            canvas.style.cursor = ghost ? 'grabbing' : next ? 'pointer' : '';
            tip.textContent = ghost ? '' : (next?.action.tip ?? '');
            app.render();
        }
        if (tip.textContent) {
            tip.style.left =
                Math.max(0, Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 4)) + 'px';
            tip.style.top =
                Math.max(
                    0,
                    e.clientY + 20 + tip.offsetHeight > innerHeight
                        ? e.clientY - tip.offsetHeight - 8
                        : e.clientY + 20,
                ) + 'px';
        }
    }
    canvas.oncontextmenu=e=>{
        e.preventDefault();
        if (ghost || document.querySelector('dialog[open]')) return;
        move(e as PointerEvent);
        if (hover?.action.context) hover.action.context();
        else mapContext?.(cursor.x,cursor.y);
    };
    window.addEventListener('keydown',e=>{
        if (e.key==='ContextMenu' && !ghost && !document.querySelector('dialog[open]')) hover?.action.context?.();
    });
    canvas.onpointermove = move;
    canvas.onpointerdown = (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        move(e);
        pressed = hover;
        if (!pressed) return;
        start.copyFrom(cursor);
        canvas.setPointerCapture(e.pointerId);
        paint(pressed);
        app.render();
    };
    canvas.onpointerup = (e) => {
        if (!pressed || !e.isPrimary || e.button !== 0) return;
        move(e);
        const t = pressed,
            drag = !!ghost;
        ghost?.destroy();
        ghost = undefined;
        pressed = undefined;
        paint(t);
        app.render();
        tip.textContent = '';
        if (drag) t.action.drop?.(cursor.x, cursor.y,rotation);
        else if (t === hover) t.action.run(e.shiftKey, e.ctrlKey || e.metaKey);
    };
    canvas.onpointercancel = canvas.onpointerleave = () => {
        const t = pressed ?? hover;
        pressed = hover = undefined;
        ghost?.destroy();
        ghost = undefined;
        tip.textContent = '';
        canvas.style.cursor = '';
        if (t) {
            paint(t);
            app.render();
        }
    };
}
