import { Sprite, Texture } from 'pixi.js';
import { ensureFont, textureOf } from './assets';
import { METRICS, linesFor, wrapLines, type TextSpec } from './text-layout';

export { linesFor, wrapLines, type TextSpec } from './text-layout';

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
