import type { TextSpec } from './text-layout';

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
