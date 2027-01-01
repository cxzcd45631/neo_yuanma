import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gui = readFileSync(resolve(here, 'generated/gui-values.json'), 'utf8');
const constants = readFileSync(resolve(here, 'generated/constants.json'), 'utf8');
const imageSizes = readFileSync(resolve(here, 'generated/image-sizes.json'), 'utf8');
const resources = readFileSync(resolve(here, 'generated/resources.json'), 'utf8');

await build({
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    entryPoints: [resolve(here, 'src/main.ts')],
    outfile: resolve(here, 'dist/game.js'),
    define: {
        __GUI_VALUES__: gui,
        __CONSTANTS__: constants,
        __IMAGE_SIZES__: imageSizes,
        __RESOURCES__: resources,
    },
});
console.log('built dist/game.js');
