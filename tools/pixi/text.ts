const fonts = {
    pixelmid: '179_Preloader_PixelMid_pixelmid.ttf',
    pixeltiny: '169_Preloader_PixelTiny_pixeltiny.ttf',
    pixelsupertiny: '159_Preloader_PixelSuperTiny_pixelsupertiny.ttf'
};
export type Label = {font:keyof typeof fonts; value:string; color:number; size:number; align:CanvasTextAlign};
const loaded = new Map<string,Promise<void>>();

export async function paintText(ctx:CanvasRenderingContext2D, t:Label) {
    const {font, size, align, value} = t;
    if (!fonts[font]) throw Error('Unknown font '+font);
    if (!loaded.has(font)) {
        const face = new FontFace(font, 'url(../../assets/fonts/'+fonts[font]+')');
        loaded.set(font, face.load().then(f=>{ document.fonts.add(f); }));
    }
    await loaded.get(font);
    ctx.font = size+'px '+font;
    ctx.fontKerning = 'none';
    const width = ctx.canvas.width-4;
    const lines:string[] = [];
    for (const paragraph of value.split(/\r\n?|\n/)) {
        let line = '';
        // Keep closing punctuation with the preceding character at a line break.
        for (const char of paragraph.match(/.[，。！？、；：,.!?）”]*/gu)??[]) {
            if (line && ctx.measureText(line+char).width>width) {
                lines.push(line);
                line='';
            }
            line+=char;
        }
        lines.push(line);
    }
    // FlxText has a two-pixel inset. hhea ascent and line height in 1024-em units.
    const [ascent,advance] = {pixelmid:[512,704],pixeltiny:[880,1072],pixelsupertiny:[640,896]}[font];
    const step = size*advance/1024;
    let baseline = 2+size*ascent/1024;
    ctx.textAlign=align;
    const x=align==='center'?ctx.canvas.width/2:align==='right'?width+2:2;
    // The probe reports only the default colour for ranges formatted by AS3.
    let color=t.color;
    if (!color) {
        if (value.startsWith('使用:')) color=0x00ff00;
        else if (/赤脚|抓伤|流血|视野不佳/.test(value)) color=0xff5d37;
        else if (/吃了|又能看到/.test(value)) color=0x00ff00;
        else if (/颤抖/.test(value)) color=0xffc600;
        else if (/回合结束|营地增益/.test(value)) color=0xffffff;
    }
    for (const line of lines) {
        if (color) {
            ctx.fillStyle='black';
            ctx.fillText(line,x+1,Math.round(baseline)+1);
        }
        ctx.fillStyle='#'+color.toString(16).padStart(6,'0');
        ctx.fillText(line,x,Math.round(baseline));
        baseline+=step;
    }
    return lines.length>Math.round((ctx.canvas.height-4)/step);
}
