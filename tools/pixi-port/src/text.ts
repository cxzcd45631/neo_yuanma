import { Sprite, Texture } from 'pixi.js';
import { ensureFont, textureOf } from './assets';

// hhea ascent/advance in 1024-em units for the embedded pixel fonts. The same
// values were measured from the SWF in the old replay renderer (tools/pixi/text.ts).
const METRICS: Record<string, { ascent: number; advance: number }> = {
    pixelmid: { ascent: 512, advance: 704 },
    pixeltiny: { ascent: 880, advance: 1072 },
    pixelsupertiny: { ascent: 640, advance: 896 },
};

export type TextSpec = {
    text: string;
    width: number;
    font: string;
    size: number;
    color: number;
    align: 'left' | 'center' | 'right';
};

export function wrapLines(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
    const maxWidth = Math.max(1, width - 4);
    const lines: string[] = [];
    for (const paragraph of value.split(/\r\n?|\n/)) {
        let line = '';
        for (const char of paragraph.match(/.[，。！？、；：,.!?）”]*/gu) ?? []) {
            if (line && ctx.measureText(line + char).width > maxWidth) {
                lines.push(line);
                line = '';
            }
            line += char;
        }
        lines.push(line);
    }
    return lines;
}

export function linesFor(spec: TextSpec): string[] {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${spec.size}px ${spec.font}`;
    return wrapLines(ctx, spec.text, spec.width);
}

export class FlxTextSprite {
    readonly sprite = new Sprite();
    private signature = '';

    constructor(readonly spec: TextSpec) {
        const sprite = this.sprite;
        const destroySprite = sprite.destroy.bind(sprite);
        sprite.destroy = ((options?: Parameters<Sprite['destroy']>[0]) => {
            const texture = sprite.texture;
            const base = typeof options === 'boolean' ? { children: options } : options ?? {};
            destroySprite(base);
            if (texture && texture !== Texture.EMPTY && !texture.destroyed) texture.destroy(true);
        }) as Sprite['destroy'];
        this.update(spec);
    }

    get width(): number {
        return this.sprite.texture.width;
    }

    get height(): number {
        return this.sprite.texture.height;
    }

    update(spec: TextSpec): void {
        const signature = JSON.stringify(spec);
        if (signature === this.signature) return;
        this.signature = signature;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(spec.width));
        const ctx = canvas.getContext('2d')!;
        ctx.font = `${spec.size}px ${spec.font}`;
        ctx.textBaseline = 'alphabetic';
        ctx.fontKerning = 'none';
        const lines = wrapLines(ctx, spec.text, canvas.width);
        const metrics = METRICS[spec.font];
        if (!metrics) throw Error('Unknown font ' + spec.font);
        const step = (spec.size * metrics.advance) / 1024;
        // FlxText adds 4 px to the summed line metrics; keep the same height so
        // layout/tests agree with captured FlxText bounds.
        canvas.height = Math.max(1, Math.floor(lines.length * step + 4));
        ctx.font = `${spec.size}px ${spec.font}`;
        ctx.fontKerning = 'none';
        ctx.textAlign = spec.align;
        const x = spec.align === 'center' ? canvas.width / 2 : spec.align === 'right' ? canvas.width - 2 : 2;
        let baseline = 2 + (spec.size * metrics.ascent) / 1024;
        const color = spec.color ? spec.color.toString(16).padStart(6, '0') : 'ffffff';
        for (const line of lines) {
            if (spec.color) {
                ctx.fillStyle = '#000000';
                ctx.fillText(line, x + 1, Math.round(baseline) + 1);
            }
            ctx.fillStyle = '#' + color;
            ctx.fillText(line, x, Math.round(baseline));
            baseline += step;
        }
        const previous = this.sprite.texture;
        this.sprite.texture = Texture.from(canvas);
        this.sprite.texture.source.scaleMode = 'nearest';
        if (previous && previous !== Texture.EMPTY) previous.destroy(true);
    }

    destroy(): void {
        this.sprite.destroy();
    }
}

export function makeTextSprite(spec: TextSpec): FlxTextSprite {
    return new FlxTextSprite(spec);
}

export async function preloadFonts(): Promise<void> {
    await Promise.all([ensureFont('pixelmid'), ensureFont('pixeltiny'), ensureFont('pixelsupertiny')]);
}

export { textureOf };
