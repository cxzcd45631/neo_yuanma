import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { DataHandler } from './data-handler';
import { textureOf } from './assets';
import { FlxTextSprite, type TextSpec } from './text';
import { clientToLogical } from './input';

export const GUI = __GUI_VALUES__ as Record<string, Record<string, any>>;
export const RES = '2';

export function point(key: string): { x: number; y: number } {
    const value = GUI[RES][key] as { x: number; y: number } | undefined;
    if (!value || typeof value.x !== 'number') throw Error('Missing GUI point ' + key);
    return value;
}
export function number(key: string): number {
    const value = GUI[RES][key];
    if (typeof value !== 'number') throw Error('Missing GUI int ' + key);
    return value;
}
export function string(key: string): string {
    const value = GUI[RES][key];
    if (typeof value !== 'string') throw Error('Missing GUI string ' + key);
    return value;
}

export function toLogical(canvas: HTMLCanvasElement, ev: PointerEvent | MouseEvent): { x: number; y: number } {
    return clientToLogical(canvas, ev.clientX, ev.clientY);
}

// GUIInventorySlot.SetupCapBox: copies a (w*zoom) x (h*zoom) region of
// GUIGrid.png from the untransformed bitmap, then scales it by Item.zoom.
export function makeGridSprite(dh: DataHandler, x: number, y: number, w: number, h: number, zoom = 2): Sprite {
    const found = dh.getImage('GUIGrid.png', '');
    const img = found.image;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, w / zoom, h / zoom, 0, 0, w, h);
    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'nearest';
    const sprite = new Sprite(texture);
    const destroySprite = sprite.destroy.bind(sprite);
    sprite.destroy = ((options?: Parameters<Sprite['destroy']>[0]) => {
        const base = typeof options === 'boolean' ? { children: options } : options ?? {};
        destroySprite({ ...base, texture: true, textureSource: true });
    }) as Sprite['destroy'];
    sprite.x = x;
    sprite.y = y;
    return sprite;
}

export function clearContainer(layer: Container): void {
    for (const child of layer.removeChildren()) child.destroy({ children: true });
}

export function bodyStyle(text: string, width: number, color = 0xffffff, align: 'left' | 'center' | 'right' = 'left'): TextSpec {
    return {
        text,
        width,
        font: string('strBodyFontName'),
        size: number('nBodyFontSize'),
        color,
        align,
    };
}

export function tinyStyle(text: string, width: number, color = 0xffffff, align: 'left' | 'center' | 'right' = 'left'): TextSpec {
    return {
        text,
        width,
        font: string('strTinyFontName'),
        size: number('nTinyFontSize'),
        color,
        align,
    };
}

// Lightweight TextPopUp using the same width/padding as src/TextPopUp.as.
export class Tooltip {
    readonly root = new Container();
    private readonly bg = new Graphics();
    private readonly icon = new Sprite();
    private readonly label: FlxTextSprite;
    private spec: TextSpec;
    visible = false;

    constructor() {
        this.root.addChild(this.bg);
        this.root.addChild(this.icon);
        this.spec = tinyStyle('', number('TextPopUp.width'), 0xffffff);
        this.label = new FlxTextSprite(this.spec);
        this.root.addChild(this.label.sprite);
        this.root.visible = false;
    }

    show(text: string, icon: Texture | null, mouseX: number, mouseY: number): void {
        this.spec = { ...this.spec, text };
        this.label.update(this.spec);
        if (icon) {
            this.icon.texture = icon;
            this.icon.visible = true;
        } else {
            this.icon.visible = false;
        }
        const padding = 2;
        const iconW = icon ? icon.width : 0;
        const iconH = icon ? icon.height : 0;
        const bgW = iconW + this.spec.width + padding * 3;
        const bgH = Math.max(iconH, this.label.height) + padding * 2;
        let x = mouseX + 16;
        let y = mouseY;
        // TextPopUp.Move clamps against the play area bottom (height - camMsg.minheight).
        const maxX = number('width');
        const maxY = number('height') - number('PlayState.camMsg.minheight');
        if (x + bgW > maxX) x = x - bgW - 16;
        if (y + bgH > maxY) y = maxY - bgH;
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        this.bg.clear();
        this.bg.rect(x, y, bgW, bgH).fill({ color: 0x000000, alpha: 0.8 });
        this.icon.position.set(x + padding, y + padding);
        this.label.sprite.position.set(x + padding + iconW + padding, y + padding);
        this.root.visible = true;
    }

    hide(): void {
        this.root.visible = false;
    }

    snapshot(): { visible: boolean; text: string; x: number; y: number } {
        return {
            visible: this.root.visible,
            text: this.spec.text,
            x: this.root.x,
            y: this.root.y,
        };
    }
}

export function makeButtonTexture(dh: DataHandler, name: string): { texture: Texture; key: string } {
    const found = dh.getImage(name, '');
    return { texture: textureOf(found.name, found.image), key: found.name };
}
