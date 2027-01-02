import { createHash } from 'node:crypto';
import { createEngine, makeLcg } from './engine-harness.mjs';
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a, 'true'];
}));
const seed = Number(args.seed ?? 2026);
const ctx = await createEngine({ seed });
const rng = makeLcg(Number(args.rng ?? seed));
ctx.world.endTurn(rng);
const state = {
    seed, rngCalls: rng.calls(), date: ctx.engine.date, turns: ctx.world.turns,
    inventory: ctx.engine.inventorySnapshot().items.map((i) => [i.uid, i.defId, i.count]),
    conditions: [...ctx.engine.conditions.entries()].filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]),
    creatures: ctx.world.ai.creatures.map((c) => [c.id, c.templateId, c.col, c.row, c.conditions]),
    messages: ctx.world.messages.map((m) => m.text).slice(-6),
    ground: Object.keys(ctx.engine.inventorySnapshot().ground ?? {}).sort(),
};
const hash = createHash('sha256').update(JSON.stringify(state)).digest('hex');
process.stdout.write(JSON.stringify({ seed, turns: state.turns, rngCalls: state.rngCalls, date: state.date, hash }) + '\n');
