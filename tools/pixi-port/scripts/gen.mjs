// Read the original AS3 sources and emit the layout/constant tables used by the port.
// This keeps GUI positions and menu strings traceable to src/GUIValues.as and
// src/DataHandler.as instead of copying numbers out of captured frames.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const out = resolve(here, '../generated');
mkdirSync(out, { recursive: true });

function evalNumberOrString(expr) {
    const cleaned = expr
        .replace(/StageScaleMode\.NO_SCALE/g, '"noScale"')
        .replace(/StageScaleMode\.SHOW_ALL/g, '"showAll"')
        .replace(/StageScaleMode\.FULL_SCREEN_INTERACTIVE/g, '"fullScreenInteractive"')
        .replace(/StageScaleMode\.NORMAL/g, '"normal"')
        .replace(/StageDisplayState\.FULL_SCREEN_INTERACTIVE/g, '"fullScreenInteractive"')
        .replace(/StageDisplayState\.NORMAL/g, '"normal"')
        .trim();
    if (/^(true|false|null)$/.test(cleaned)) return Function(`return ${cleaned};`)();
    if (/^-?[0-9.eE+\-*/ ()]+$/.test(cleaned)) return Function(`return (${cleaned});`)();
    if (/^"[^"]*"$/.test(cleaned) || /^'[^']*'$/.test(cleaned)) return Function(`return ${cleaned};`)();
    if (/^new FlxPoint\(/.test(cleaned)) return cleaned;
    return cleaned;
}

function parseGuiValues(source) {
    const dicts = [0, 1, 2, 3, 4].map(() => ({}));
    let offset = [0, 0];
    const lines = source.split(/\r?\n/);
    for (const raw of lines) {
        const line = raw.trim();
        const off = /^_loc1_\s*=\s*new FlxPoint\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\);$/.exec(line);
        if (off) {
            offset = [Number(off[1]), Number(off[2])];
            continue;
        }
        const point = /^m_vDicts\[(\d+)\]\["([^"]+)"\]\s*=\s*new FlxPoint\((.+)\);$/.exec(line);
        if (point) {
            const index = Number(point[1]);
            const key = point[2];
            const args = splitArgs(point[3]);
            const evalAxis = (expr) => Function(
                'ox', 'oy',
                `return (${expr.replace(/_loc1_\.x/g, 'ox').replace(/_loc1_\.y/g, 'oy')});`,
            )(offset[0], offset[1]);
            dicts[index][key] = { x: evalAxis(args[0]), y: evalAxis(args[1]) };
            continue;
        }
        const value = /^m_vDicts\[(\d+)\]\["([^"]+)"\]\s*=\s*(.+);$/.exec(line);
        if (value) {
            const index = Number(value[1]);
            const key = value[2];
            dicts[index][key] = evalNumberOrString(value[3]);
        }
    }
    // GUIValues copies dictionary 0 into types 3 and 4, overriding zoom.
    dicts[3] = { ...structuredClone(dicts[0]), zoom: 2 };
    dicts[4] = { ...structuredClone(dicts[0]), zoom: 3 };
    return dicts;
}

function splitArgs(text) {
    // All FlxPoint constructors used in GUIValues have two simple numeric terms.
    const comma = text.indexOf(',');
    if (comma < 0) throw Error('Unexpected FlxPoint args: ' + text);
    return [text.slice(0, comma), text.slice(comma + 1)];
}

const guiSource = readFileSync(resolve(root, 'src/GUIValues.as'), 'utf8');
const gui = parseGuiValues(guiSource);
writeFileSync(resolve(out, 'gui-values.json'), JSON.stringify(gui, null, 2) + '\n');

const dataHandler = readFileSync(resolve(root, 'src/DataHandler.as'), 'utf8');
function literal(name) {
    const match = new RegExp(`public\\s+static\\s+var\\s+${name}\\s*:\\s*String\\s*=\\s*([\\s\\S]*?);`).exec(
        dataHandler,
    );
    if (!match) throw Error('Missing DataHandler.' + name);
    return Function(`return (${match[1]});`)();
}
const constants = {
    version: literal('m_strVersion'),
    copyright: literal('m_strCopyright'),
    credits: literal('m_strCredits'),
    creditRoles: literal('m_strCreditRoles'),
    productURL: literal('strProductURL'),
    saveBind: literal('m_strSaveGameBind'),
    prefsBind: literal('m_strPrefsBind'),
    nFPS: 60,
    creditsSource: 'src/DataHandler.as:117-121',
};
writeFileSync(resolve(out, 'constants.json'), JSON.stringify(constants, null, 2) + '\n');

// PNG header dimensions for all original images (used by the item/container
// model to know stored/equipped item sizes without loading pixel data).
const imgDir = resolve(root, 'img');
const imageSizes = {};
for (const name of readdirSync(imgDir)) {
    if (!name.toLowerCase().endsWith('.png')) continue;
    const head = readFileSync(resolve(imgDir, name)).subarray(0, 24);
    if (head.length < 24) continue;
    imageSizes[name] = [head.readUInt32BE(16), head.readUInt32BE(20)];
}
writeFileSync(resolve(out, 'image-sizes.json'), JSON.stringify(imageSizes) + '\n');

// Resource inventory: fonts, sounds and procedural animation clips used by the
// port. Sound cues are the embedded class names in src/NEOScavengerSounds.as and
// the asset filenames keep that cue as their last underscore segment.
const fontDir = resolve(root, 'assets/fonts');
const fonts = readdirSync(fontDir).filter((name) => name.toLowerCase().endsWith('.ttf')).sort();
const soundDir = resolve(root, 'assets/sounds');
const sounds = readdirSync(soundDir).filter((name) => name.toLowerCase().endsWith('.mp3')).sort().map((file) => {
    const id = file.replace(/\.mp3$/i, '').split('_').pop();
    return { file, cue: id };
});
const animations = [
    {
        id: 'preloader-progress', source: 'src/Preloader.as:100-140', kind: 'procedural',
        assets: ['177_Preloader_ImgLoadingBar.png'], status: 'ported',
        note: '加载进度条按 percent 重绘，四段阈值颜色 0.25/0.5/0.75',
    },
    {
        id: 'title-scroll-parallax', source: 'src/GUIEscMenu.as:260-285,575-600', kind: 'procedural',
        assets: ['titleScrollBg.png', 'titleScrollMtns.png', 'titleScrollIslands.png', 'titleScrollMid.png', 'titleScrollTrees.png', 'titleScrollGrass.png'],
        status: 'ported', note: '六层视差循环，每帧 0.5 * speedFactor 像素',
    },
    {
        id: 'title-sparkle', source: 'src/GUIEscMenu.as:580-582', kind: 'procedural',
        assets: ['Sparkle.png'], status: 'ported',
        note: '缩放 cos(timer/60/10) 与角速度 200 度/秒',
    },
    {
        id: 'encounter-button-on', source: 'src/PlayState.as:1122', kind: 'frame-list',
        assets: ['btn_inv_menu_respond.png', 'btn_inv_menu_respond_on.png'], status: 'ported',
        note: '按钮 on 状态双帧由 ImgButton 切换',
    },
    {
        id: 'weather-sky', source: 'src/WeatherNode.as:258-266,373-460', kind: 'sprite-set',
        assets: ['SkyDay.png', 'SkyNight.png', 'SkyCloud.png', 'SkyRain.png', 'SkySnow.png'], status: 'ported',
        note: '按天气/时间切换 5 张天空精灵',
    },
    {
        id: 'weather-precip-vfx', source: 'src/WeatherNode.as:560-690', kind: 'particle-system',
        assets: ['VFXRain.png', 'VFXSnow.png'], status: 'ported',
        note: '100 雨滴/雪花粒子，使用独立视觉随机流，不消耗游戏随机游标',
    },
];
const imageListText = readFileSync(resolve(root, 'getimages.php'), 'utf8');
const imageListMatch = /nRows=(\d+)/.exec(imageListText);
const imagesCount = imageListMatch ? Number(imageListMatch[1]) : readdirSync(imgDir).filter((name) => name.toLowerCase().endsWith('.png')).length;
writeFileSync(resolve(out, 'resources.json'), JSON.stringify({ fonts, sounds, images: imagesCount, animations }, null, 2) + '\n');
console.log('generated resources.json');

console.log('generated gui-values.json, constants.json, image-sizes.json and resources.json');
