export type TextSpec = {
    text: string;
    width: number;
    font: string;
    size: number;
    color: number;
    align: 'left' | 'center' | 'right';
};

// hhea ascent/advance in 1024-em units for the embedded pixel fonts. The same
// values were measured from the SWF in the old replay renderer (tools/pixi/text.ts).
export const METRICS: Record<string, { ascent: number; advance: number }> = {
    pixelmid: { ascent: 512, advance: 704 },
    pixeltiny: { ascent: 880, advance: 1072 },
    pixelsupertiny: { ascent: 640, advance: 896 },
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
