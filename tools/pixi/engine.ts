import { paintText, type Label } from './text';
import { panel } from './panels';
import { Application, Container, Graphics, Matrix, Sprite, Texture, Rectangle } from 'pixi.js';

type Transform = [number, number, number, number, number, number];
type Rect = { width: number; height: number; screen: Transform };
type Camera = Rect & { visible: boolean };
export type Draw = Rect & {
    camera: number;
    image: string | null;
    argb?: string;
    alpha: number;
    order: number;
    text?: Label;
    background?: string;
    tile?: number;
    frame: number;
    x: number;
    y: number;
    button?: { tip?: string; mask: boolean; threshold: number };
    scaleImage?: boolean;
    turns?:number;
    rotatable?:boolean;
    solid?: boolean;
};
export type Frame = {
    width: number;
    height: number;
    cameras: Camera[];
    elements: Draw[];
    maps?: TileMap[];
};

async function raster(e: Draw) {
    const bytes = Uint8Array.from(e.argb!.match(/../g)!, (x) => parseInt(x, 16));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const pixels = new Uint8ClampedArray(await new Response(stream).arrayBuffer());
    if (pixels.length !== e.width * e.height * 4) throw Error('Invalid layer length ' + e.order);
    for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i];
        pixels[i] = pixels[i + 1];
        pixels[i + 1] = pixels[i + 2];
        pixels[i + 2] = pixels[i + 3];
        pixels[i + 3] = alpha;
    }
    const canvas = document.createElement('canvas');
    canvas.width = e.width;
    canvas.height = e.height;
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, e.width, e.height), 0, 0);
    return Texture.from(canvas);
}

type TileMap = {
    before: number;
    camera: number;
    image: string;
    screen: Transform;
    cells: {
        name: string;
        srcX: number;
        srcY: number;
        width: number;
        height: number;
        x: number;
        y: number;
    }[];
};
const images = new Map<string, Promise<HTMLImageElement>>();
// The full item table loads 442 images during boot. Chrome rejects img.decode()
// with EncodingError once too many decodes are in flight at once (about the
// first 256 succeed), so decode through a small queue and retry any transient failure.
const decodeQueue: (() => void)[] = [];
let decoding = 0;
const DECODE_LIMIT = 12;
function acquireDecode() {
    if (decoding < DECODE_LIMIT) {
        decoding++;
        return Promise.resolve();
    }
    return new Promise<void>((resolve) => decodeQueue.push(resolve));
}
function releaseDecode() {
    const next = decodeQueue.shift();
    if (next) next();
    else decoding--;
}
async function decodeImage(src: string) {
    await acquireDecode();
    const img = new Image();
    img.src = src;
    try {
        await img.decode();
        return img;
    } finally {
        releaseDecode();
    }
}
export function load(name: string):Promise<HTMLImageElement> {
    if (!images.has(name)) {
        // Keep the original and left-facing variants in separate image/texture caches.
        if (name.startsWith('mirror:')) {
            images.set(name,load(name.slice(7)).then(original=>{
                const canvas=document.createElement('canvas');
                canvas.width=original.width;
                canvas.height=original.height;
                const ctx=canvas.getContext('2d')!;
                ctx.setTransform(-1,0,0,1,canvas.width,0);
                ctx.drawImage(original,0,0);
                return decodeImage(canvas.toDataURL());
            }));
            return images.get(name)!;
        }
        const src = '../../img/' + encodeURIComponent(name);
        images.set(
            name,
            (async () => {
                let last: unknown;
                for (let attempt = 0; attempt < 4; attempt++) {
                    try {
                        return await decodeImage(attempt ? src + '?retry=' + attempt : src);
                    } catch (error) {
                        last = error;
                        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
                    }
                }
                throw last;
            })(),
        );
    }
    return images.get(name)!;
}
export const app = new Application();
const frames = new Map<string, Texture>();
export async function texture(name: string) {
    const img = await load(name);
    if (!frames.has(name)) {
        const t = Texture.from(img);
        t.source.scaleMode = 'nearest';
        frames.set(name, t);
    }
    return frames.get(name)!;
}
let disposable: Texture[] = [];
export async function draw(scene: string, frame: Frame, mode = 'live', sprites?: Map<Draw, Sprite>) {
    const layers = mode === 'layers',
        legacy = layers || mode === 'png';
    const stats = {
        scene,
        png: 0,
        raster: 0,
        missing: 0,
        text: 0,
        generated: 0,
        tiles: 0,
        skipped: 0,
        overflow: [] as number[],
    };
    for (const child of app.stage.removeChildren()) child.destroy({ children: true });
    for (const t of disposable) t.destroy(true);
    disposable = [];
    const cameras = frame.cameras.map((cam) => {
        const group = new Container();
        group.visible = cam.visible;
        app.stage.addChild(group);
        const mask = new Graphics().rect(0, 0, cam.width, cam.height).fill(0xffffff);
        mask.setFromMatrix(new Matrix(...cam.screen));
        app.stage.addChild(mask);
        group.mask = mask;
        return group;
    });
    const draws = frame.elements.filter((e) => frame.cameras[e.camera].visible && e.alpha > 0);
    // Only one wound is visible in the captured medical panel. Other 484x564
    // composites are empty hit regions without exported bitmap data.
    const wound = scene === 'body' && !sprites ? draws.find((e) => !e.image && e.width === 484) : null;
    const assets = await Promise.all(
        draws.map(async (e) => {
            if (layers && e.argb) {
                stats.raster++;
                const t = await raster(e);
                disposable.push(t);
                return t;
            }
            if (e === wound) {
                const ctx = document.createElement('canvas').getContext('2d')!;
                ctx.canvas.width = e.width;
                ctx.canvas.height = e.height;
                for (const name of ['x2_WoundLCCCutMild.png', 'x2_WoundLCCBloodMild.png']) {
                    ctx.drawImage(await load(name), 0, 0);
                }
                stats.generated++;
                const t = Texture.from(ctx.canvas);
                disposable.push(t);
                return t;
            }
            if (e.image) {
                const t = await texture(e.image);
                if (e.scaleImage || (t.width === e.width && t.height === e.height)) {
                    stats.png++;
                    return t;
                }
                if (!legacy && t.width % e.width === 0 && t.height === e.height) {
                    stats.png++;
                    return new Texture({
                        source: t.source,
                        frame: new Rectangle(e.width * e.frame, 0, e.width, e.height),
                    });
                }
            }
            if (legacy) {
                stats.missing++;
                return null;
            }
            const canvas = document.createElement('canvas');
            canvas.width = e.width;
            canvas.height = e.height;
            const ctx = canvas.getContext('2d')!;
            if (e.text) {
                if (e.background) {
                    ctx.fillStyle = e.background;
                    ctx.fillRect(0, 0, e.width, e.height);
                }
                if (await paintText(ctx, e.text)) stats.overflow.push(e.order);
                stats.text++;
            } else if (await panel(ctx, scene, e.x, load, e.tile)) stats.generated++;
            else {
                stats.skipped++;
                return null;
            }
            const t = Texture.from(canvas);
            disposable.push(t);
            return t;
        }),
    );
    let index = 0;
    // During the crafting transition all four icons still share the drag origin.
    // Pack them into the first row of the available-materials grid.
    const grid =
        scene === 'craft' && !legacy && !sprites
            ? draws.find((e) => e.width === 400 && e.height === 580)
            : null;
    let offset = 0;
    for (const e of frame.elements) {
        for (const map of frame.maps ?? []) {
            if (map.before !== e.order || !frame.cameras[map.camera].visible) continue;
            const atlas = await texture(map.image);
            const group = new Container();
            group.setFromMatrix(new Matrix(...map.screen));
            cameras[map.camera].addChild(group);
            for (const c of map.cells) {
                const rect = new Rectangle(c.srcX, c.srcY, c.width, c.height);
                const tile = new Sprite(new Texture({ source: atlas.source, frame: rect }));
                tile.position.set(c.x, c.y);
                group.addChild(tile);
                stats.tiles++;
            }
        }
        if (!frame.cameras[e.camera].visible || e.alpha <= 0) continue;
        const t = assets[index++];
        if (!t) continue;
        t.source.scaleMode = 'nearest';
        const sprite = new Sprite(t);
        if (!(layers && e.argb)) sprite.alpha = e.alpha;
        sprite.setFromMatrix(new Matrix(...e.screen));
        if (grid && e.image?.startsWith('x2_Itm') && e.x === 13) {
            sprite.position.set(grid.screen[4] + offset, grid.screen[5]);
            offset += e.width;
        }
        if (e.scaleImage) {
            const turns=e.turns??0;
            sprite.width = turns%2 ? e.height : e.width;
            sprite.height = turns%2 ? e.width : e.height;
            if (turns) {
                sprite.angle=90*turns;
                if (turns===1 || turns===2) sprite.x+=e.width;
                if (turns>=2) sprite.y+=e.height;
            }
        }
        sprites?.set(e, sprite);
        cameras[e.camera].addChild(sprite);
    }
    app.render();
    Object.assign(window, { stats });
    return stats;
}
