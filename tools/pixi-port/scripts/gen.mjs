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
console.log('generated gui-values.json, constants.json and image-sizes.json');
