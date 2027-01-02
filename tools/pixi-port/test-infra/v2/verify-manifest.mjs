import { loadManifest, loadMap, simulateManifestMutation, validateCoverage } from './manifest.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const manifest = loadManifest();
const map = loadMap();
const simulate = args.simulate ?? 'none';
if (simulate !== 'none') {
    const mutated = simulateManifestMutation(manifest, map, simulate);
    const result = validateCoverage(mutated.manifest, mutated.map);
    if (result.ok) {
        console.error(`[v2-manifest] simulation ${simulate} unexpectedly passed`);
        process.exit(2);
    }
    console.log(JSON.stringify({ simulate, expectedFailure: true, errors: result.errors.slice(0, 3) }));
    process.exit(0);
}
const result = validateCoverage(manifest, map);
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exit(1);
