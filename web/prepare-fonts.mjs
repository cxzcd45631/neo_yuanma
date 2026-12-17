import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { browserCompatibleFont, format4Overflows } from './font-compat.mjs'
const source = new URL('../assets/fonts/179_Preloader_PixelMid_pixelmid.ttf', import.meta.url)
const original = readFileSync(source)
if (!format4Overflows(original).length) throw Error('Expected the source PixelMid cmap boundary case')
const fixed = browserCompatibleFont(original)
if (format4Overflows(fixed).length) throw Error('Unable to normalize PixelMid cmap')
const destination = new URL('./src/generated/', import.meta.url)
mkdirSync(destination, { recursive: true })
writeFileSync(new URL('pixelmid.ttf', destination), fixed)
console.log('PixelMid browser copy: converted Flash cmap mappings to Unicode format 12')
