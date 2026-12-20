import { build } from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';

const options = { bundle: true, minify: true };
await build({ ...options, entryPoints: ['render.ts'], outfile: 'bundle.js' });

// Compile the stable parts of the captured layouts. Save files never contain
// a captured frame, and the playable page never requests a sample at runtime.
const layouts = {};
for (const scene of 'menu2 options pause new2 cryo map2 bag body craft camp vehicle traits minimap battle forest forestPrep forestResult'.split(
    ' ',
)) {
    const { elements, cameras, maps, width, height } = JSON.parse(
        readFileSync('../layout/samples-fixed/' + scene + '.json', 'utf8'),
    );
    const visible = elements.filter(
        (e) =>
            cameras[e.camera].visible &&
            e.alpha > 0 &&
            !(e.camera === 1 && e.text) &&
            !(
                scene === 'cryo' &&
                (e.width === 520 || (e.text && e.x >= 593) || e.image?.startsWith('x2_Itm'))
            ) &&
            !(scene.startsWith('forest') && (e.order === 8 || e.image?.startsWith('x2_Itm'))) &&
            !(scene === 'battle' && [8, 70, 71, 72, 73].includes(e.order)) &&
            !(scene === 'traits' && e.image?.startsWith('x2_Itm')) &&
            !(scene === 'craft' && e.image?.startsWith('x2_Itm')) &&
            !e.text?.value.startsWith('Hex Movement'),
    );
    layouts[scene] = { width, height, cameras, maps, elements: visible };
}
await build({
    ...options,
    entryPoints: ['game.ts'],
    outfile: 'game.js',
    define: {
        ITEM_SOUNDS: JSON.stringify(Object.fromEntries(readdirSync('../../assets/sounds').flatMap(file=>{
            const match=/_((?:cue)[^_]+)(?:_|\.mp3)/i.exec(file);
            return match ? [[match[1].toLowerCase(),file]] : [];
        }))),
        LAYOUTS: JSON.stringify(layouts),
        BUTTONS: JSON.stringify(readdirSync('../../img').filter((n) => n.includes('btn_'))),
    },
});
